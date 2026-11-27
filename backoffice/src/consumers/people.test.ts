import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backofficeConsumer as c } from "./backoffice";
import { fixtureState } from "./fixtures";
import { globalSearch } from "./filters";
import { personActionBlocked, ticketOf } from "./personActions";
import type { ApiInvitation, ApiPerson } from "./adapters";

vi.mock("./session", () => ({
  getAccessToken: async () => "token-de-prueba",
  onUnauthorized: vi.fn(),
  logout: vi.fn(),
}));

/* Las personas se ubican por su correo: sus UUID son opacos y los tests no los importan. */
const EMAILS = {
  jr: "jorge.ruiz@example.com",
  jm: "jorge.martin@example.com",
  js: "jorgina.sala@example.com",
  jrp: "jruizprieto@example.com",
  jp: "jorge.p@example.com",
  jv: "jorge.vidal@example.com",
};
type Key = keyof typeof EMAILS;

const person = (key: Key) => c.getSnapshot().people.find((p) => p.email === EMAILS[key])!;
const idOf = (key: Key) => person(key).id;

/* Lo que devuelve la API al cambiar a una persona (la fila de la lista, sin Cognito). */
const apiPerson = (key: Key, status = "ACTIVE"): ApiPerson => ({
  uuid: idOf(key),
  name: person(key).name,
  email: EMAILS[key],
  status,
  date_joined: "2025-04-04T10:00:00Z",
  last_access_at: null,
  memberships: [],
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();
const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    method: init.method,
    path: url.replace(/^.*\/api\/backoffice\//, ""),
    body: init.body ? JSON.parse(String(init.body)) : undefined,
    auth: (init.headers as Record<string, string>).Authorization,
  }));

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  c.seed(fixtureState());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("acciones del equipo sobre personas", () => {
  it("restablece la verificación: petición, aviso de éxito y MFA conservado hasta recargar", async () => {
    fetchMock.mockResolvedValue(json(apiPerson("jr")));
    const toast = await c.runPersonAction(
      idOf("jr"),
      "reset-mfa",
      "SOP-2290: ha cambiado de móvil",
    );
    expect(requests()).toEqual([
      {
        method: "POST",
        path: `people/${idOf("jr")}/reset-mfa`,
        auth: "Bearer token-de-prueba",
        body: { reason: "SOP-2290: ha cambiado de móvil" },
      },
    ]);
    expect(toast).toContain("Jorge Ruiz");
    expect(person("jr").alert).toMatchObject({
      tone: "success",
      title: "Verificación restablecida",
    });
    expect(person("jr").alert?.text).toContain("SOP-2290");
    expect(person("jr").mfa).toBe("Activa, con app de autenticación");
  });

  it("tras la acción caducan la auditoría, Inicio y su detalle", async () => {
    const id = idOf("jr");
    c.seed({
      status: {
        ...c.getSnapshot().status,
        [`person:${id}`]: { loaded: true, loading: false, stale: false, error: null },
      },
    });
    fetchMock.mockResolvedValue(json(apiPerson("jr")));
    await c.runPersonAction(id, "close-sessions", "Equipo robado");
    const { status } = c.getSnapshot();
    expect(status[`person:${id}`].stale).toBe(true);
    expect(status.teamActions.stale).toBe(true);
    expect(status["audit:30"].stale).toBe(true);
  });

  it("bloquear exige motivo y el correo; la API recibe el correo escrito", async () => {
    await expect(c.runPersonAction(idOf("js"), "block", " ", "otro")).rejects.toMatchObject({
      name: "PersonFieldError",
      errors: { reason: expect.any(String), email: expect.any(String) },
    });
    await expect(c.runPersonAction(idOf("js"), "block", "Fraude")).rejects.toMatchObject({
      errors: { email: expect.any(String) },
    });
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue(json(apiPerson("js", "BLOCKED")));
    await c.runPersonAction(idOf("js"), "block", "Fraude", " JORGINA.sala@example.com ");
    expect(requests()[0]).toMatchObject({
      path: `people/${idOf("js")}/block`,
      body: { reason: "Fraude", email: " JORGINA.sala@example.com " },
    });
    expect(person("js")).toMatchObject({ status: "Bloqueada", action: { kind: "unblock" } });

    fetchMock.mockResolvedValue(json(apiPerson("js")));
    await c.runPersonAction(idOf("js"), "unblock", "Resuelto");
    expect(person("js")).toMatchObject({ status: "Activa" });
  });

  it("un error de campo del servidor vuelve como error del formulario", async () => {
    fetchMock.mockResolvedValue(json({ email: ["Type the email of the person as shown."] }, 400));
    await expect(
      c.runPersonAction(idOf("js"), "block", "Fraude", EMAILS.js),
    ).rejects.toMatchObject({ name: "PersonFieldError", field: "email" });
  });

  it("rechaza en el cliente acciones que no aplican, sin llamar a la API", async () => {
    await expect(
      c.runPersonAction(idOf("jv"), "block", "x", "jorge.vidal@example.com"),
    ).rejects.toThrow("Ya tiene");
    await expect(c.runPersonAction(idOf("jp"), "password-link", "x")).rejects.toThrow(
      "invitación",
    );
    await expect(c.runPersonAction(idOf("jr"), "unblock", "x")).rejects.toThrow(
      "No tiene el acceso",
    );
    await expect(c.runPersonAction("jr", "unblock", "x")).rejects.toThrow("No existe");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("el enlace de contraseña va a password-reset", async () => {
    fetchMock.mockResolvedValue(json(apiPerson("jm")));
    await c.runPersonAction(idOf("jm"), "password-link", "Pedido por el cliente");
    expect(requests()[0].path).toBe(`people/${idOf("jm")}/password-reset`);
    expect(JSON.stringify(person("jm").alert)).not.toMatch(/mock|backend/i);
  });

  it("reenviar una invitación usa el uuid de la invitación", async () => {
    const invitation: ApiInvitation = {
      uuid: idOf("jp"),
      organization: "o",
      organization_name: "Mercado Hostelero del Sur",
      email: EMAILS.jp,
      role: "OPERATOR",
      expires_at: "2026-11-02T10:00:00Z",
      created_at: "2026-10-15T10:00:00Z",
    };
    fetchMock.mockResolvedValue(json(invitation));
    await c.runPersonAction(idOf("jp"), "resend-invite", "Pedido por el cliente");
    expect(requests()[0]).toMatchObject({
      method: "POST",
      path: `invitations/${idOf("jp")}/resend`,
      body: { reason: "Pedido por el cliente" },
    });
    expect(person("jp")).toMatchObject({ status: "Invitación pendiente" });
    expect(person("jp").alert?.title).toBe("Invitación reenviada");
  });

  it("un 503 de Cognito sale con su aviso y no cambia la fila", async () => {
    fetchMock.mockResolvedValue(json({ detail: "Cognito is unavailable." }, 503));
    const before = person("jr");
    await expect(c.runPersonAction(idOf("jr"), "close-sessions", "x")).rejects.toMatchObject({
      status: 503,
      message: "Cognito no ha respondido y no se ha cambiado nada. Inténtalo más tarde.",
    });
    expect(person("jr")).toBe(before);
  });

  it("el buscador global muestra el estado si no está activa", async () => {
    const sub = () => globalSearch("jorge martin", c.getSnapshot())[0].sub;
    expect(sub()).toBe("Persona, jorge.martin@example.com");
    fetchMock.mockResolvedValue(json(apiPerson("jm", "BLOCKED")));
    await c.runPersonAction(idOf("jm"), "block", "Fraude", "jorge.martin@example.com");
    expect(sub()).toBe("Persona, jorge.martin@example.com, bloqueada");
  });

  it("restablecer la verificación no se ofrece sin MFA ni con el acceso bloqueado", () => {
    expect(personActionBlocked(person("jrp"), "reset-mfa")).toContain("verificación");
    expect(personActionBlocked(person("jv"), "reset-mfa")).toContain("bloqueado");
    expect(personActionBlocked(person("jr"), "reset-mfa")).toBe("");
  });

  it("reconoce el ticket SOP solo al principio del motivo", () => {
    expect(ticketOf("sop-1234: algo")).toBe("SOP-1234");
    expect(ticketOf("ver SOP-1234")).toBe("");
    expect(ticketOf("SOP-12345")).toBe("");
  });
});
