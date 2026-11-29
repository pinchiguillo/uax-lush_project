import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { backofficeConsumer as Consumer } from "./backoffice";

vi.mock("./session", () => ({
  getAccessToken: async () => "token-de-prueba",
  onUnauthorized: vi.fn(),
  logout: vi.fn(),
}));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const page = <T>(results: T[], count = results.length) => ({ count, next: null, results });

const S = "7973966a-63d8-435a-bcd3-7a2da852d556";

const ME = {
  uuid: "u1",
  name: "Irene Campos",
  email: "irene@example.com",
  roles: ["staff:support"],
  preferences: { theme: "dark", search_organizations: true, search_people: false, search_invoices: true },
};

// Más reciente, seq más alto: la API ordena por -seq.
const event = (n: number) => ({
  uuid: `e${n}`,
  seq: 100 - n,
  occurred_at: "2026-10-26T10:00:00Z",
  actor: { uuid: "u1", name: "Irene Campos" },
  organization: null,
  organization_name: null,
  type: "ACCOUNT",
  action: "account.suspended",
  target_ref: "ORG-0001",
  reason: "",
  ticket: "",
  person: null,
  support: null,
});

/* Responde por ruta (sin el origen ni la query) con lo que diga `routes`; lo demás es un 404. */
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const routes = (table: Record<string, () => Response | Promise<Response>>) =>
  fetchMock.mockImplementation(async (url, init) => {
    const path = url.replace(/^.*\/api\/backoffice\//, "").split("?")[0];
    const handler = table[`${init.method} ${path}`];
    return handler ? handler() : json({ detail: "Not found." }, 404);
  });
const urls = () => fetchMock.mock.calls.map(([url]) => url.replace(/^.*\/api\/backoffice\//, ""));

let c: typeof Consumer;
beforeEach(async () => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  vi.resetModules();
  c = (await import("./backoffice")).backofficeConsumer;
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("store por recursos", () => {
  it("al importarlo no pide nada y el estado vacío está completo", () => {
    expect(fetchMock).not.toHaveBeenCalled();
    const s = c.getSnapshot();
    expect(s.preferences.theme).toBe("light");
    expect(s.organizations).toEqual([]);
    expect(s.organizationTotals.Todas).toBe(0);
  });

  it("ensure carga el recurso, lo marca como cargado y adapta /me", async () => {
    routes({ "GET me": () => json(ME) });
    await c.ensure("me");
    const s = c.getSnapshot();
    expect(s.status.me).toEqual({ loaded: true, loading: false, stale: false, error: null });
    expect(s.currentStaff).toMatchObject({ name: "Irene Campos", roles: ["staff:support"], role: "Soporte" });
    expect(s.preferences).toEqual({
      theme: "dark",
      search: { organizations: true, people: false, invoices: true },
    });
  });

  it("comparte la petición en curso y no repite un recurso ya cargado", async () => {
    routes({ "GET me": () => json(ME) });
    await Promise.all([c.ensure("me"), c.ensure("me")]);
    await c.ensure("me");
    expect(urls()).toEqual(["me"]);
  });

  it("invalidate lo marca caducado, mantiene el dato y ensure lo recarga", async () => {
    routes({ "GET me": () => json(ME) });
    await c.ensure("me");
    c.invalidate("me", "nunca-cargado");
    expect(c.getSnapshot().status.me.stale).toBe(true);
    expect(c.getSnapshot().status["nunca-cargado"]).toBeUndefined();
    expect(c.getSnapshot().currentStaff.name).toBe("Irene Campos");
    await c.ensure("me");
    expect(urls()).toEqual(["me", "me"]);
    expect(c.getSnapshot().status.me.stale).toBe(false);
  });

  it("un error no se vuelve a pedir solo ni deja el recurso caducado; retry sí lo pide", async () => {
    routes({ "GET me": () => json({ detail: "Forbidden" }, 403) });
    await c.ensure("me");
    expect(c.getSnapshot().status.me).toMatchObject({ loaded: false, loading: false, stale: false });
    expect(c.getSnapshot().status.me.error).toMatchObject({ status: 403 });
    await c.ensure("me");
    expect(urls()).toEqual(["me"]);

    routes({ "GET me": () => json(ME) });
    await c.retry("me");
    expect(c.getSnapshot().status.me).toEqual({ loaded: true, loading: false, stale: false, error: null });
  });

  it("si falla la recarga de un recurso caducado, sigue el dato viejo y no se pide en bucle", async () => {
    routes({ "GET me": () => json(ME) });
    await c.ensure("me");
    c.invalidate("me");
    routes({ "GET me": () => json({ detail: "x" }, 500) });
    await c.ensure("me");
    await c.ensure("me");
    expect(urls()).toEqual(["me", "me"]);
    expect(c.getSnapshot().status.me).toMatchObject({ loaded: true, stale: false });
    expect(c.getSnapshot().status.me.error).toMatchObject({ status: 500 });
    expect(c.getSnapshot().currentStaff.name).toBe("Irene Campos");

    // Una nueva caducidad limpia el error: el recurso vuelve a pedirse.
    routes({ "GET me": () => json(ME) });
    c.invalidate("me");
    expect(c.getSnapshot().status.me.error).toBeNull();
    await c.ensure("me");
    expect(urls()).toEqual(["me", "me", "me"]);
    expect(c.getSnapshot().status.me).toEqual({ loaded: true, loading: false, stale: false, error: null });
  });

  it("un fallo que no es de la API se registra y no se hace pasar por uno de red", async () => {
    const log = vi.spyOn(console, "error").mockImplementation(() => undefined);
    routes({ "GET organizations": () => json(page([{ uuid: "o1" }])) });
    await c.ensure("organizations");
    expect(log).toHaveBeenCalledTimes(1);
    log.mockRestore();
    expect(c.getSnapshot().status.organizations.loaded).toBe(false);
    // Un aviso propio: «Sin conexión» (status 0) sería mentira.
    expect(c.getSnapshot().status.organizations.error).toMatchObject({ status: 500 });
  });

  it("un fallo de red se queda como error del recurso", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await c.ensure("catalog");
    expect(c.getSnapshot().status.catalog.error).toMatchObject({
      status: 0,
      message: "No hay conexión con la API.",
    });
  });

  it("seed recalcula los totales de organizaciones", () => {
    c.seed({ organizations: [{ status: "Activa" }, { status: "Baja" }] as never });
    expect(c.getSnapshot().organizationTotals).toMatchObject({ Todas: 2, Activa: 1, Baja: 1 });
  });

  it("las organizaciones se piden en páginas de 200 hasta tenerlas todas", async () => {
    const org = (n: number) => ({
      uuid: `o${n}`,
      code: `ORG-${n}`,
      name: `Org ${n}`,
      plan: "BASIC",
      status: n % 2 ? "ACTIVE" : "TRIAL",
      trial_ends_on: null,
      account_manager: null,
      payment_method: "",
      created_at: "2026-01-01T00:00:00Z",
      last_access_at: null,
      usage: { warehouses: 0, max_warehouses: 1, people: 0, max_people: 5 },
      settings: null,
      transfer: null,
    });
    const rows = Array.from({ length: 250 }, (_, n) => org(n));
    fetchMock.mockImplementation(async (url) => {
      const offset = Number(new URL(url).searchParams.get("offset"));
      return json(page(rows.slice(offset, offset + 200), 250));
    });
    await c.ensure("organizations");
    // Orden fijo: el de por defecto (último acceso) se mueve entre páginas.
    expect(urls().map((u) => u.split("?")[1])).toEqual([
      "ordering=code&limit=200&offset=0",
      "ordering=code&limit=200&offset=200",
    ]);
    expect(c.getSnapshot().organizations).toHaveLength(250);
    // Sin último acceso en ninguna: queda el orden por code.
    expect(c.getSnapshot().organizations[0].id).toBe("o0");
    expect(c.getSnapshot().organizationTotals).toMatchObject({ Todas: 250, Activa: 125, "En prueba": 125 });
  });

  it("people suma las invitaciones y conserva el MFA ya cargado al recargar", async () => {
    const person = {
      uuid: "p1",
      name: "Ana",
      email: "ana@example.com",
      status: "ACTIVE",
      date_joined: "2025-01-01T00:00:00Z",
      last_access_at: null,
      memberships: [],
    };
    routes({
      "GET people": () => json(page([person])),
      "GET invitations": () =>
        json(
          page([
            {
              uuid: "i1",
              organization: "o1",
              organization_name: "Org",
              email: "pepe@example.com",
              role: "OPERATOR",
              expires_at: "2026-11-02T00:00:00Z",
              created_at: "2026-10-26T00:00:00Z",
            },
          ]),
        ),
      "GET people/p1": () => json({ ...person, cognito: { enabled: true, status: "CONFIRMED", mfa: ["SMS_MFA"] } }),
    });
    await c.ensure("people");
    await c.ensure("person:p1");
    expect(c.getSnapshot().people.map((p) => [p.id, p.status, p.mfa])).toEqual([
      ["p1", "Activa", "Activa, por SMS"],
      ["i1", "Invitación pendiente", ""],
    ]);
    c.invalidate("people");
    await c.ensure("people");
    expect(c.getSnapshot().people[0].mfa).toBe("Activa, por SMS");
  });
});

describe("detalle de persona", () => {
  it("al recargar conserva el aviso de una acción, también el de bloqueo", async () => {
    const person = {
      uuid: "p1",
      name: "Ana",
      email: "ana@example.com",
      status: "BLOCKED",
      date_joined: "2025-01-01T00:00:00Z",
      last_access_at: null,
      memberships: [],
      cognito: null,
    };
    routes({ "GET people/p1": () => json(person) });
    c.seed({
      people: [
        {
          id: "p1",
          alert: { tone: "danger", title: "Acceso bloqueado", text: "Lo bloqueó Ana el 27 nov: motivo" },
        },
      ] as never,
    });
    await c.ensure("person:p1");
    expect(c.getSnapshot().people[0].alert?.text).toBe("Lo bloqueó Ana el 27 nov: motivo");
  });
});

describe("auditoría por periodos", () => {
  it("pide el periodo al servidor con staff=1 y solo vale el último cargado", async () => {
    routes({ "GET audit-events": () => json(page([event(1), event(2)], 5)) });
    await c.ensure("audit:7");
    const params = new URL(fetchMock.mock.calls[0][0]).searchParams;
    expect(params.get("staff")).toBe("1");
    expect(params.get("limit")).toBe("200");
    expect(new Date(params.get("since")!).getTime()).toBeLessThanOrEqual(Date.now());
    expect(c.getSnapshot()).toMatchObject({ eventsCount: 5, eventsPeriod: 7 });
    expect(c.getSnapshot().events).toHaveLength(2);

    await c.ensure("audit:30");
    expect(c.getSnapshot().status["audit:7"]).toBeUndefined();
    expect(c.getSnapshot().status["audit:30"].loaded).toBe(true);
    expect(c.getSnapshot().eventsPeriod).toBe(30);
  });

  it("«Cargar más» sigue por seq con el mismo since, sin offset", async () => {
    routes({ "GET audit-events": () => json(page([event(1), event(2)], 3)) });
    await c.ensure("audit:30");
    const since = new URL(fetchMock.mock.calls[0][0]).searchParams.get("since");
    routes({ "GET audit-events": () => json(page([event(3)], 1)) });
    await c.loadMoreEvents();
    const params = new URL(fetchMock.mock.calls.at(-1)![0]).searchParams;
    expect(params.get("before")).toBe("98");
    expect(params.get("since")).toBe(since);
    expect(params.get("offset")).toBeNull();
    expect(c.getSnapshot()).toMatchObject({ eventsCount: 3 });
    expect(c.getSnapshot().events).toHaveLength(3);
  });

  it("«Cargar más» descarta la página si mientras tanto se cambió de periodo", async () => {
    routes({ "GET audit-events": () => json(page([event(1), event(2)], 3)) });
    await c.ensure("audit:7");
    let release!: () => void;
    routes({
      "GET audit-events": () => new Promise<Response>((r) => (release = () => r(json(page([event(3)], 1))))),
    });
    const more = c.loadMoreEvents();
    await vi.waitFor(() => expect(release).toBeDefined());
    routes({ "GET audit-events": () => json(page([event(9)], 1)) });
    await c.ensure("audit:30");
    release();
    await more;
    expect(c.getSnapshot()).toMatchObject({ eventsPeriod: 30, eventsCount: 1 });
    expect(c.getSnapshot().events).toHaveLength(1);
  });

  it("invalidate de audit:* caduca el periodo cargado", async () => {
    routes({ "GET audit-events": () => json(page([event(1)])) });
    await c.ensure("audit:7");
    c.invalidate("audit:*");
    expect(c.getSnapshot().status["audit:7"].stale).toBe(true);
  });
});

describe("ficha y soporte", () => {
  const detail = {
    uuid: "o1",
    code: "ORG-0001",
    name: "Org Uno",
    plan: "BASIC",
    status: "ACTIVE",
    trial_ends_on: null,
    account_manager: null,
    payment_method: "",
    created_at: "2026-01-01T00:00:00Z",
    last_access_at: null,
    usage: { warehouses: 1, max_warehouses: 1, people: 1, max_people: 5 },
    settings: null,
    transfer: null,
    members: [{ uuid: "p1", name: "Ana Soler", email: "ana@example.com", role: "ADMINISTRATOR" }],
    warehouses: [],
  };

  it("org:<id> trae la ficha, las notas (lista sin paginar) y su actividad", async () => {
    routes({
      "GET organizations/o1": () => json(detail),
      "GET organizations/o1/notes": () =>
        json([{ uuid: "n1", author: { name: "Irene" }, text: "Hola", created_at: "2026-10-26T10:00:00Z" }]),
      "GET audit-events": () => json(page([event(1)])),
    });
    await c.ensure("org:o1");
    const s = c.getSnapshot();
    expect(s.organizations.map((o) => o.id)).toEqual(["o1"]);
    expect(s.orgNotesById.o1).toEqual([{ author: "Irene", date: "26 oct", text: "Hola" }]);
    expect(s.organizationProfiles.o1.contact).toMatchObject({ name: "Ana Soler", role: "Administración" });
    expect(s.organizationProfiles.o1.supportPeople).toEqual([{ id: "p1", label: "Ana Soler, Administración" }]);
    expect(s.organizationProfiles.o1.activity).toHaveLength(1);
    const params = new URL(fetchMock.mock.calls.at(-1)![0]).searchParams;
    expect(params.get("organization")).toBe("o1");
    // Solo el staff: lo que hacen los miembros en la app no es actividad de la ficha.
    expect(params.get("staff")).toBe("1");
  });

  it("abre una sesión de soporte y la termina; un 409 al terminar vale como terminada", async () => {
    const session = {
      uuid: "s1",
      organization: "o1",
      person: "p1",
      reason: "SOP-1: ayuda",
      minutes: 30,
      started_at: "2026-10-26T10:00:00Z",
      ends_at: "2026-10-26T10:30:00Z",
      active: true,
    };
    routes({
      "POST support-sessions": () => json(session, 201),
      "POST support-sessions/s1/end": () => json({ detail: "La sesión de soporte ya ha terminado." }, 409),
    });
    const id = await c.startSupportSession("o1", { id: "p1", name: "Ana Soler" }, " SOP-1: ayuda ", 30);
    expect(id).toBe("s1");
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({
      organization: "o1",
      person: "p1",
      reason: "SOP-1: ayuda",
      minutes: 30,
    });
    expect(c.getSnapshot().supportViews.s1.session).toMatchObject({ person: "Ana Soler", active: true });
    await c.endSupportSession("s1");
    expect(c.getSnapshot().supportViews.s1).toMatchObject({ session: { active: false }, client: null });
  });

  it("una colisión que persiste al terminar la sesión de soporte es un fallo, no «ya terminada»", async () => {
    c.seed({
      supportViews: { s1: { session: { id: "s1", orgId: "o1", active: true }, client: null } } as never,
    });
    routes({
      "POST support-sessions/s1/end": () =>
        json({ detail: "La operación ha chocado con otra; vuelve a intentarla." }, 409),
    });
    await expect(c.endSupportSession("s1")).rejects.toMatchObject({ status: 409 });
    expect(c.getSnapshot().supportViews.s1.session.active).toBe(true);
  });

  it("si se invalida mientras carga, se vuelve a pedir al llegar", async () => {
    let release!: () => void;
    let calls = 0;
    routes({
      "GET organizations/o1": () =>
        calls++ ? json(detail) : new Promise<Response>((r) => (release = () => r(json(detail)))),
      "GET organizations/o1/notes": () => json([]),
      "GET audit-events": () => json(page([])),
    });
    const loading = c.ensure("org:o1");
    await vi.waitFor(() => expect(release).toBeDefined());
    c.invalidate("org:o1");
    release();
    await loading;
    // Lo que llegó es de antes de la mutación: se vuelve a pedir solo.
    await vi.waitFor(() => expect(urls().filter((u) => u === "organizations/o1")).toHaveLength(2));
    await vi.waitFor(() => expect(c.getSnapshot().status["org:o1"]).toMatchObject({ loaded: true, stale: false }));
  });

  it("support:<id> no pide nada a la API si el id no es un uuid", async () => {
    await c.ensure("support:../people/x");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(c.getSnapshot().status["support:../people/x"].error).toMatchObject({ status: 404 });
  });

  it("support:<id> trae la sesión, la vista del cliente y el nombre de la persona", async () => {
    routes({
      [`GET support-sessions/${S}`]: () =>
        json({
          uuid: S,
          organization: "o1",
          person: "p1",
          reason: "r",
          minutes: 15,
          started_at: "2026-10-26T10:00:00Z",
          ends_at: "2099-10-26T10:15:00Z",
          active: true,
        }),
      [`GET support-sessions/${S}/client`]: () =>
        json({
          person: "p1",
          role: "ADMINISTRATOR",
          warehouses: [
            { code: "MAD-01", name: "Coslada", city: "Madrid", color_index: 1, role: "ADMINISTRATOR", occupancy_pct: 85.6, occupancy_warning_pct: 80 },
          ],
          alerts: { open: 2, critical: 1 },
          activity: [{ action: "inventory.adjusted", target_ref: "x", occurred_at: "2026-10-26T09:00:00Z", warehouse: "MAD-01" }],
        }),
      "GET organizations/o1": () =>
        json({ uuid: "o1", members: [{ uuid: "p1", name: "Ana Soler", email: "a@b.es", role: "ADMINISTRATOR" }] }),
    });
    await c.ensure(`support:${S}`);
    const view = c.getSnapshot().supportViews[S];
    expect(view.session.person).toBe("Ana Soler");
    expect(view.client).toMatchObject({
      role: "Administración",
      alerts: { open: 2, critical: 1 },
      warehouses: [{ code: "MAD-01", tone: 2, occupancy: 86, warningPct: 80 }],
    });
  });
});

describe("preferencias", () => {
  it("manda los interruptores planos y deja el valor nuevo", async () => {
    routes({ "PATCH me": () => json(ME) });
    await c.updatePreferences({ theme: "dark", search: { organizations: true, people: false, invoices: true } });
    expect(JSON.parse(String(fetchMock.mock.calls[0][1].body))).toEqual({
      preferences: {
        theme: "dark",
        search_organizations: true,
        search_people: false,
        search_invoices: true,
      },
    });
    expect(c.getSnapshot().preferences.theme).toBe("dark");
  });

  it("si el servidor lo rechaza, vuelve al valor anterior y lanza el error", async () => {
    routes({ "PATCH me": () => json({ detail: "x" }, 500) });
    const seen: string[] = [];
    c.subscribe(() => seen.push(c.getSnapshot().preferences.theme));
    await expect(c.updatePreferences({ theme: "dark" })).rejects.toMatchObject({ status: 500 });
    expect(seen).toEqual(["dark", "light"]);
    expect(c.getSnapshot().preferences.theme).toBe("light");
  });
});
