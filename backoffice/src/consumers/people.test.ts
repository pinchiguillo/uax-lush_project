import { afterEach, describe, expect, it, vi } from "vitest";
import { filterAuditEvents, globalSearch } from "./filters";
import { personActionBlocked, ticketOf } from "./personActions";

const load = async () => {
  const stored = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => stored.get(key) ?? null,
    setItem: (key: string, value: string) => stored.set(key, value),
  });
  vi.resetModules();
  const mod = await import("./backoffice");
  return { ...mod, stored };
};

/* Las personas se ubican por su correo: sus UUID son opacos y los tests no importan las semillas. */
const EMAILS = {
  jr: "jorge.ruiz@example.com",
  jm: "jorge.martin@example.com",
  js: "jorgina.sala@example.com",
  jrp: "jruizprieto@example.com",
  jp: "jorge.p@example.com",
  jv: "jorge.vidal@example.com",
};
type Key = keyof typeof EMAILS;
type Consumer = { getSnapshot: () => ReturnType<typeof import("./backoffice").backofficeConsumer.getSnapshot> };

const person = (c: Consumer, key: Key) =>
  c.getSnapshot().people.find((p) => p.email === EMAILS[key])!;
const idOf = (c: Consumer, key: Key) => person(c, key).id;

afterEach(() => {
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("acciones del equipo sobre personas", () => {
  it("restablece la verificación con éxito y deja rastro", async () => {
    const { backofficeConsumer: c } = await load();
    const before = c.getSnapshot();
    const toast = await c.runPersonAction(idOf(c, "jr"), "reset-mfa", "SOP-2290: ha cambiado de móvil");
    expect(toast).toContain("Jorge Ruiz");
    const p = person(c, "jr");
    expect(p.mfa).toBe("Pendiente de configurar");
    expect(p.sessions).toBe("Ninguna");
    expect(p.openSessions).toBe(0);
    expect(p.alert).toMatchObject({ tone: "success", title: "Verificación restablecida" });
    expect(p.action.kind).toBe("password-link");
    const s = c.getSnapshot();
    expect(s.events[0]).toMatchObject({
      name: s.currentStaff.name,
      type: "Seguridad",
      ticket: "SOP-2290",
      org: "Norvia Distribución",
    });
    expect(s.auditTotal30Days).toBe(before.auditTotal30Days + 1);
    expect(s.teamActions[0].auditQuery).toBe("SOP-2290");
  });

  it("bloquear exige motivo y el correo; una persona con varias organizaciones deja un evento por cada una", async () => {
    const { backofficeConsumer: c } = await load();
    await expect(c.runPersonAction(idOf(c, "js"), "block", " ", "otro")).rejects.toMatchObject({
      name: "PersonFieldError",
      errors: { reason: expect.any(String), email: expect.any(String) },
    });
    await expect(c.runPersonAction(idOf(c, "js"), "block", "Fraude")).rejects.toMatchObject({
      errors: { email: expect.any(String) },
    });
    expect(person(c, "js").status).toBe("Activa");
    const n = c.getSnapshot().events.length;
    await c.runPersonAction(idOf(c, "js"), "block", "Fraude", " JORGINA.sala@example.com ");
    expect(person(c, "js")).toMatchObject({ status: "Bloqueada", openSessions: 0 });
    expect(c.getSnapshot().events.length).toBe(n + 2);
    expect(c.getSnapshot().teamActions.filter((t) => t.action.includes("bloqueó")).length).toBe(1);
    await c.runPersonAction(idOf(c, "js"), "unblock", "Resuelto");
    expect(person(c, "js")).toMatchObject({ status: "Activa" });
  });

  it("rechaza acciones que no aplican", async () => {
    const { backofficeConsumer: c } = await load();
    await expect(c.runPersonAction(idOf(c, "jm"), "close-sessions", "x")).rejects.toThrow("sesiones");
    await expect(c.runPersonAction(idOf(c, "jrp"), "reset-mfa", "x")).rejects.toThrow("verificación");
    await expect(c.runPersonAction(idOf(c, "jv"), "block", "x", "jorge.vidal@example.com")).rejects.toThrow(
      "Ya tiene",
    );
    await expect(c.runPersonAction("jr", "unblock", "x")).rejects.toThrow("No existe");
  });

  it("funciona con invitaciones sin nombre y no afirma haber enviado nada", async () => {
    const { backofficeConsumer: c } = await load();
    await c.runPersonAction(idOf(c, "jp"), "resend-invite", "Pedido por el cliente");
    const p = person(c, "jp");
    expect(p.alert?.title).toContain("registrado");
    expect(JSON.stringify(p.alert)).not.toMatch(/enviada|ha enviado/i);
    expect(c.getSnapshot().events[0].action).toContain("jorge.p@example.com");
    expect(personActionBlocked(p, "password-link")).toContain("invitación");
  });

  it("sin ticket, Últimas acciones lleva a los eventos de esa persona y de nadie más", async () => {
    const { backofficeConsumer: c } = await load();
    await c.runPersonAction(idOf(c, "jr"), "close-sessions", "Pedido por el cliente");
    await c.runPersonAction(idOf(c, "jrp"), "password-link", "Pedido por el cliente");
    const s = c.getSnapshot();
    const query = s.teamActions[1].auditQuery;
    expect(query).toBe("jorge.ruiz@example.com");
    const found = filterAuditEvents(s.events, { query }).map((e) => e.action);
    expect(found).toContain("cerró las sesiones abiertas de jorge.ruiz@example.com");
    expect(found.join()).not.toContain("jruizprieto");
  });

  it("desbloquear no promete que la persona pueda entrar", async () => {
    const { backofficeConsumer: c } = await load();
    await c.runPersonAction(idOf(c, "jrp"), "block", "Fraude", "jruizprieto@example.com");
    await c.runPersonAction(idOf(c, "jrp"), "unblock", "Resuelto");
    expect(JSON.stringify(person(c, "jrp").alert)).not.toMatch(/puede|entrar/i);
    expect(person(c, "jrp").alert?.text).toContain(c.getSnapshot().currentStaff.name);
  });

  it("ningún texto habla del mock", async () => {
    const { backofficeConsumer: c } = await load();
    await c.runPersonAction(idOf(c, "jm"), "password-link", "Pedido por el cliente");
    expect(JSON.stringify(person(c, "jm").alert)).not.toMatch(/mock/i);
  });

  it("el buscador global muestra el estado si no está activa", async () => {
    const { backofficeConsumer: c } = await load();
    const sub = () => globalSearch("jorge martin", c.getSnapshot())[0].sub;
    expect(sub()).toBe("Persona, jorge.martin@example.com");
    await c.runPersonAction(idOf(c, "jm"), "block", "Fraude", "jorge.martin@example.com");
    expect(sub()).toBe("Persona, jorge.martin@example.com, bloqueada");
  });

  it("cierra sesiones y las deja a cero", async () => {
    const { backofficeConsumer: c } = await load();
    await c.runPersonAction(idOf(c, "js"), "close-sessions", "Equipo robado");
    expect(person(c, "js")).toMatchObject({ sessions: "Ninguna", openSessions: 0 });
  });

  it("persiste solo los cambios por persona y los recupera", async () => {
    const first = await load();
    const id = idOf(first.backofficeConsumer, "jr");
    await first.backofficeConsumer.runPersonAction(id, "reset-mfa", "SOP-2290: móvil");
    const raw = [...first.stored.values()][0];
    const saved = JSON.parse(raw);
    expect(Object.keys(saved.personChanges)).toEqual([id]);
    expect(saved.personLog).toHaveLength(1);

    vi.resetModules();
    const second = await import("./backoffice");
    const p = second.backofficeConsumer.getSnapshot().people.find((x) => x.id === id)!;
    expect(p.mfa).toBe("Pendiente de configurar");
    const s = second.backofficeConsumer.getSnapshot();
    expect(s.events[0].ticket).toBe("SOP-2290");
    expect(
      s.teamActions.filter(
        (t) =>
          t.meta === "Ahora" &&
          t.action === "restableció la verificación en dos pasos de jorge.ruiz@example.com",
      ),
    ).toHaveLength(1);
    expect(s.teamActions[0].auditQuery).toBe("SOP-2290");
  });

  it("ignora cambios guardados corruptos", async () => {
    const { STORAGE_KEY, backofficeConsumer: seeded } = await import("./backoffice");
    const jr = idOf(seeded, "jr");
    const stored = new Map<string, string>([
      [
        STORAGE_KEY,
        JSON.stringify({
          personChanges: { [jr]: { status: "Rota" }, [idOf(seeded, "jm")]: 3, nadie: null },
          personLog: [{ personId: jr }, 7],
        }),
      ],
    ]);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: () => {},
    });
    vi.resetModules();
    const { backofficeConsumer: c } = await import("./backoffice");
    expect(person(c, "jr")).toMatchObject({ mfa: "Activa, con app de autenticación" });
  });

  it("reconoce el ticket SOP solo al principio del motivo", () => {
    expect(ticketOf("sop-1234: algo")).toBe("SOP-1234");
    expect(ticketOf("ver SOP-1234")).toBe("");
    expect(ticketOf("SOP-12345")).toBe("");
  });
});
