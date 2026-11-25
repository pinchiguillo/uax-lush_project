import { afterEach, describe, expect, it, vi } from "vitest";
import { ORG, PERSON } from "./testIds";
import { isUuid } from "./uuid";

const V2 = "estiba-backoffice-v2";
const V3 = "estiba-backoffice-v3";

const note = { author: "Sara Llorente", date: "2 oct", text: "Vuelve el lunes", pinned: true };
const event = (orgId: string, over = {}) => ({
  name: "Irene Campos",
  action: "hizo algo",
  org: "Agroval Cooperativa",
  orgId,
  type: "Plan",
  day: "Hoy, lunes 26 de octubre",
  time: "12:20",
  age: 0,
  mode: "",
  extra: "",
  ticket: "",
  reason: "Motivo",
  ...over,
});
const teamAction = { name: "Irene Campos", action: "hizo algo", meta: "Ahora", auditQuery: "x" };

/* Una caché de la v2 completa: ids de semilla, una organización creada y una persona. */
const legacy = () => ({
  orgNotesById: {
    "ORG-0412": [note],
    "ORG-0750": [{ ...note, text: "Nota de la creada" }],
    "ORG-9999": [note],
  },
  preferences: { theme: "dark", search: { organizations: false, people: true, invoices: false } },
  createdOrganizations: [
    {
      organization: {
        id: "ORG-0750",
        name: "Aceites del Sur",
        cif: "B12345678",
        plan: "Profesional",
        planNote: "Prueba hasta el 9 nov",
        status: "En prueba",
        warehouses: 0,
        maxWh: 3,
        people: 1,
        maxPeople: 10,
        joined: "26 oct",
        last: "Ahora",
        owner: "Óscar Pita",
        province: "Jaén",
      },
      admin: { name: "Rosa Mena", email: "rosa@aceites.example" },
      event: event("ORG-0750", { type: "Cuenta", org: "Aceites del Sur" }),
      teamAction,
    },
  ],
  organizationChanges: {
    "ORG-0377": { plan: "Empresa", maxWh: 10, maxPeople: 50 },
    "ORG-0750": { status: "Suspendida" },
    "ORG-9999": { status: "Suspendida" },
  },
  changeLog: [
    { orgId: "ORG-0377", event: event("ORG-0377"), teamAction },
    { orgId: "ORG-9999", event: event("ORG-9999"), teamAction },
  ],
  personChanges: {
    jr: {
      status: "Activa",
      mfa: "Pendiente de configurar",
      sessions: "Ninguna",
      openSessions: 0,
      alert: { tone: "success", title: "Verificación restablecida", text: "Listo." },
      action: { label: "Enviar enlace de contraseña", kind: "password-link" },
    },
    zz: { status: "Bloqueada" },
  },
  personLog: [
    { personId: "jr", event: event("ORG-0412", { type: "Seguridad", org: "Norvia Distribución" }), teamAction },
  ],
});

describe("migración de la caché v2 a v3", () => {
  const stored = new Map<string, string>();
  const removed: string[] = [];

  const boot = async (entries: Record<string, string>, over: Record<string, unknown> = {}) => {
    stored.clear();
    removed.length = 0;
    for (const [key, value] of Object.entries(entries)) stored.set(key, value);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
      removeItem: (key: string) => {
        removed.push(key);
        stored.delete(key);
      },
      ...over,
    });
    vi.resetModules();
    return import("./backoffice");
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("la clave pasa a v3", async () => {
    expect((await boot({})).STORAGE_KEY).toBe(V3);
  });

  it("conserva notas, preferencias, creadas y cambios con los ids convertidos", async () => {
    const { backofficeConsumer: c } = await boot({ [V2]: JSON.stringify(legacy()) });
    const s = c.getSnapshot();

    const created = s.organizations.find((o) => o.code === "ORG-0750")!;
    expect(created).toMatchObject({ name: "Aceites del Sur", status: "Suspendida" });
    expect(isUuid(created.id)).toBe(true);
    expect(Object.values(ORG)).not.toContain(created.id);
    expect(s.organizations.filter((o) => o.code === "ORG-0750")).toHaveLength(1);
    expect(s.organizationTotals.Todas).toBe(152);

    expect(s.orgNotesById[ORG["ORG-0412"]].at(-1)).toEqual(note);
    expect(s.orgNotesById[created.id]).toEqual([{ ...note, text: "Nota de la creada" }]);
    expect(Object.keys(s.orgNotesById).filter((k) => !isUuid(k))).toEqual([]);

    expect(s.preferences).toEqual({
      theme: "dark",
      search: { organizations: false, people: true, invoices: false },
    });

    expect(s.organizations.find((o) => o.id === ORG["ORG-0377"])).toMatchObject({
      plan: "Empresa",
      maxWh: 10,
    });
    expect(s.organizationChanges[created.id]).toEqual({ status: "Suspendida" });
    expect(s.changeLog.map((e) => e.orgId)).toEqual([ORG["ORG-0377"]]);
    expect(s.events.filter((e) => e.orgId === created.id)).toHaveLength(1);
    expect(s.events.some((e) => e.orgId === ORG["ORG-0377"] && e.type === "Plan")).toBe(true);

    const jorge = s.people.find((p) => p.id === PERSON.jr)!;
    expect(jorge.mfa).toBe("Pendiente de configurar");
    expect(s.personLog.map((e) => [e.personId, e.event.orgId])).toEqual([
      [PERSON.jr, ORG["ORG-0412"]],
    ]);
  });

  it("descarta lo que no se puede convertir", async () => {
    const { backofficeConsumer: c } = await boot({ [V2]: JSON.stringify(legacy()) });
    const s = c.getSnapshot();
    expect(s.orgNotesById["ORG-9999"]).toBeUndefined();
    expect(s.organizationChanges["ORG-9999"]).toBeUndefined();
    expect(s.personChanges.zz).toBeUndefined();
    expect(s.changeLog).toHaveLength(1);
    expect(s.people).toHaveLength(6);
  });

  it("guarda v3 sin ids antiguos y borra v2", async () => {
    const { backofficeConsumer: c } = await boot({ [V2]: JSON.stringify(legacy()) });
    expect(stored.has(V2)).toBe(false);
    expect(removed).toEqual([V2]);
    const raw = stored.get(V3)!;
    const saved = JSON.parse(raw);
    expect(saved.createdOrganizations).toHaveLength(1);
    expect(saved.createdOrganizations[0].organization).toMatchObject({
      code: "ORG-0750",
      id: c.getSnapshot().organizations.find((o) => o.code === "ORG-0750")!.id,
    });
    expect(Object.keys(saved.orgNotesById).every(isUuid)).toBe(true);
    expect(Object.keys(saved.organizationChanges).every(isUuid)).toBe(true);
    expect(Object.keys(saved.personChanges)).toEqual([PERSON.jr]);
    expect(raw).not.toMatch(/"ORG-0(377|412)"/);
  });

  it("al volver a arrancar con v3, la creada conserva su UUID y no se vuelve a migrar", async () => {
    const first = await boot({ [V2]: JSON.stringify(legacy()) });
    const id = first.backofficeConsumer.getSnapshot().organizations.find((o) => o.code === "ORG-0750")!.id;
    const second = await boot({ [V3]: stored.get(V3)! });
    const s = second.backofficeConsumer.getSnapshot();
    expect(s.organizations.find((o) => o.code === "ORG-0750")!.id).toBe(id);
    expect(s.orgNotesById[id]).toHaveLength(1);
    expect(s.organizationChanges[ORG["ORG-0377"]]).toBeDefined();
    expect(removed).toEqual([]);
  });

  it("si hay v3, manda sobre v2 y no la toca", async () => {
    const v3 = JSON.stringify({ preferences: { theme: "light" } });
    const { backofficeConsumer: c } = await boot({ [V3]: v3, [V2]: JSON.stringify(legacy()) });
    const s = c.getSnapshot();
    expect(s.preferences.theme).toBe("light");
    expect(s.organizations.some((o) => o.code === "ORG-0750")).toBe(false);
    expect(stored.get(V3)).toBe(v3);
    expect(stored.has(V2)).toBe(true);
    expect(removed).toEqual([]);
  });

  it("sin poder guardar v3, conserva v2 y la app arranca con lo migrado", async () => {
    const { backofficeConsumer: c } = await boot(
      { [V2]: JSON.stringify(legacy()) },
      {
        setItem: () => {
          throw Error("cuota");
        },
      },
    );
    expect(stored.has(V2)).toBe(true);
    expect(removed).toEqual([]);
    expect(c.getSnapshot().preferences.theme).toBe("dark");
  });

  it("una v2 rota arranca con las semillas", async () => {
    const { backofficeConsumer: c } = await boot({ [V2]: "{no es json" });
    expect(c.getSnapshot().organizations).toHaveLength(14);
    expect(c.getSnapshot().preferences.theme).toBe("light");
    expect(stored.has(V2)).toBe(false);
    expect(stored.has(V3)).toBe(true);
  });

  it("las notas, creadas y cambios nuevos se guardan en v3 sin tocar v2", async () => {
    const { backofficeConsumer: c } = await boot({});
    await c.addOrganizationNote(ORG["ORG-0412"], "Nueva");
    expect(stored.has(V3)).toBe(true);
    expect(stored.has(V2)).toBe(false);
  });
});
