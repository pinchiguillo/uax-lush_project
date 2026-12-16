import { describe, expect, it } from "vitest";
import {
  type ApiAuditEvent,
  type ApiInvoice,
  type ApiOrganization,
  type ApiOrganizationDetail,
  type ApiPerson,
  adaptAuditEvent,
  adaptCatalog,
  adaptInvitation,
  adaptInvoice,
  adaptMe,
  adaptMfa,
  adaptOrganization,
  adaptPerson,
  adaptProfile,
  adaptTeamAction,
  attention,
  buildDashboard,
  dateLabel,
  dayHeading,
  dayLabel,
  planCode,
  relative,
} from "./adapters";

/* Instantes en hora local, como los ve el navegador: el test no depende de la zona. */
const at = (m: number, d: number, h = 0, min = 0, y = 2026) =>
  new Date(y, m - 1, d, h, min).toISOString();
const now = new Date(2026, 9, 26, 12, 20);

const manager = { uuid: "m-1", name: "Óscar Pita", email: "oscar@example.com" };

const org = (extra: Partial<ApiOrganization> = {}): ApiOrganization => ({
  uuid: "o-1",
  code: "ORG-0412",
  name: "Norvia Distribución",
  plan: "PROFESSIONAL",
  status: "ACTIVE",
  trial_ends_on: null,
  account_manager: manager,
  payment_method: "Tarjeta acabada en 4242",
  created_at: at(3, 12, 10, 0, 2025),
  last_access_at: at(10, 26, 9, 20),
  usage: { warehouses: 3, max_warehouses: 3, people: 6, max_people: 10 },
  settings: {
    legal_name: "Norvia Distribución S.L.",
    tax_id: "B12345678",
    fiscal_address: "Calle Mayor 1",
    postal_code: "28001",
    city: "Madrid",
    province: "Madrid",
    billing_email: "facturas@norvia.example",
    version: 3,
  },
  transfer: null,
  ...extra,
});

describe("fechas", () => {
  it("dayLabel y dateLabel", () => {
    expect(dayLabel("2026-10-26")).toBe("26 oct");
    expect(dateLabel(at(3, 12, 10, 0, 2025))).toBe("12 mar 2025");
  });

  it("relative: minutos, horas, día y sin actividad", () => {
    expect(relative(at(10, 26, 12, 15), now)).toBe("Hace 5 min");
    expect(relative(at(10, 26, 12, 20), now)).toBe("Hace 1 min");
    expect(relative(at(10, 26, 9, 20), now)).toBe("Hace 3 h");
    expect(relative(at(10, 22, 9, 0), now)).toBe("22 oct");
    expect(relative(at(10, 22, 9, 0, 2025), now)).toBe("22 oct 2025");
    expect(relative(null, now)).toBe("Sin actividad");
  });

  it("dayHeading: hoy y otros días", () => {
    expect(dayHeading(at(10, 26, 8, 0), now)).toBe("Hoy, lunes 26 de octubre");
    expect(dayHeading(at(10, 23, 8, 0), now)).toBe("Viernes 23 de octubre");
  });
});

describe("adaptOrganization", () => {
  it("traduce plan, estado, uso y datos de facturación", () => {
    expect(adaptOrganization(org(), now)).toEqual({
      id: "o-1",
      code: "ORG-0412",
      name: "Norvia Distribución",
      cif: "B12345678",
      plan: "Profesional",
      planNote: "",
      status: "Activa",
      warehouses: 3,
      maxWh: 3,
      people: 6,
      maxPeople: 10,
      joined: "12 mar 2025",
      last: "Hace 3 h",
      owner: "Óscar Pita",
      ownerId: "m-1",
      province: "Madrid",
      version: 3,
      trialEndsOn: null,
      billingDetails: {
        legalName: "Norvia Distribución S.L.",
        cif: "B12345678",
        address: "Calle Mayor 1",
        postalCode: "28001",
        city: "Madrid",
        province: "Madrid",
        email: "facturas@norvia.example",
        paymentMethod: "Tarjeta acabada en 4242",
      },
      transfer: undefined,
    });
  });

  it("en prueba, sin gestor ni ajustes y con traspaso", () => {
    const o = adaptOrganization(
      org({
        status: "TRIAL",
        trial_ends_on: "2026-11-09",
        account_manager: null,
        settings: null,
        transfer: {
          to: manager,
          requested_by: { uuid: "m-2", name: "Sara Llorente", email: "sara@example.com" },
          reason: "Vacaciones",
          requested_at: at(10, 25, 10, 0),
          deadline: at(11, 1, 10, 0),
        },
      }),
      now,
    );
    expect(o).toMatchObject({
      status: "En prueba",
      planNote: "Prueba hasta el 9 nov",
      trialEndsOn: "2026-11-09",
      owner: "Sin gestor",
      ownerId: "",
      cif: "",
      version: 1,
      transfer: {
        to: "Óscar Pita",
        requestedBy: "Sara Llorente",
        reason: "Vacaciones",
        requestedOn: "25 oct",
        deadline: "1 nov",
      },
    });
  });

  it("planCode deshace la etiqueta", () => {
    expect(planCode("Empresa")).toBe("ENTERPRISE");
  });
});

describe("adaptProfile", () => {
  const detail: ApiOrganizationDetail = {
    ...org(),
    members: [
      { uuid: "u-1", name: "Lucía Martín", email: "lucia@example.com", role: "ADMINISTRATOR" },
      { uuid: "u-2", name: "Jorge Ruiz", email: "jorge@example.com", role: "OPERATOR" },
    ],
    warehouses: [
      { uuid: "w-1", code: "MAD-01", name: "Coslada", city: "Madrid", color_index: 5, locations: 4200, occupancy_pct: 86.5 },
    ],
  };
  const event: ApiAuditEvent = {
    uuid: "e-1",
    seq: 1,
    occurred_at: at(10, 26, 12, 8),
    actor: { uuid: "s-1", name: "Irene Campos" },
    organization: "o-1",
    organization_name: "Norvia Distribución",
    type: "SUPPORT",
    action: "support.session_started",
    target_ref: "s",
    reason: "No le aparece el traspaso.",
    ticket: "SOP-2291",
    person: { uuid: "u-1", name: "Lucía Martín", email: "lucia@example.com" },
    support: { minutes: 30, active: true },
  };

  it("almacenes con tono y ocupación, contacto, personas y actividad", () => {
    expect(adaptProfile(detail, [event], now)).toEqual({
      warehouses: [{ code: "MAD-01", tone: 2, name: "Coslada", city: "Madrid", locations: 4200, occupancy: 86.5 }],
      contact: { name: "Lucía Martín", role: "Administración", email: "lucia@example.com" },
      supportPeople: [
        { id: "u-1", label: "Lucía Martín, Administración" },
        { id: "u-2", label: "Jorge Ruiz, Operario" },
      ],
      activity: [
        {
          who: "Irene Campos",
          staffIcon: "eye",
          text: [" entró como soporte con la vista de Lucía Martín"],
          meta: "No le aparece el traspaso. Hace 12 min",
        },
      ],
    });
  });
});

describe("personas", () => {
  const person: ApiPerson = {
    uuid: "u-2",
    name: "Jorge Ruiz",
    email: "jorge@example.com",
    status: "ACTIVE",
    date_joined: at(4, 4, 9, 0, 2025),
    last_access_at: at(10, 26, 9, 20),
    memberships: [
      {
        organization: "o-1",
        organization_name: "Norvia Distribución",
        role: "MANAGER",
        warehouses: [
          { code: "BCN-02", color_index: 1, role: "MANAGER" },
          { code: "SVQ-04", color_index: 3, role: "NONE" },
        ],
      },
      { organization: "o-2", organization_name: "Agroval", role: "ADMINISTRATOR", warehouses: [] },
    ],
  };

  it("persona activa, con MFA de Cognito", () => {
    const p = adaptPerson(person, now, { enabled: true, status: "CONFIRMED", mfa: ["SOFTWARE_TOKEN_MFA"] });
    expect(p).toMatchObject({
      id: "u-2",
      status: "Activa",
      last: "Hace 3 h",
      joined: "4 abr 2025",
      mfa: "Activa, con app de autenticación",
      action: { label: "Enviar enlace de contraseña", kind: "password-link" },
    });
    expect(p.alert).toBeUndefined();
    expect(p.orgs[0]).toEqual({
      name: "Norvia Distribución",
      orgId: "o-1",
      role: "Responsable",
      warehouses: [
        { code: "BCN-02", tone: 2, role: "Responsable" },
        { code: "SVQ-04", tone: 4, role: "Sin acceso" },
      ],
      note: "",
    });
    expect(p.orgs[1].note).toBe("En todos los almacenes");
  });

  it("persona bloqueada", () => {
    expect(adaptPerson({ ...person, status: "BLOCKED" }, now)).toMatchObject({
      status: "Bloqueada",
      mfa: "Cargando…",
      alert: { tone: "danger", title: "Acceso bloqueado" },
      action: { label: "Desbloquear", kind: "unblock" },
    });
  });

  it("adaptMfa", () => {
    expect(adaptMfa(undefined)).toBe("Cargando…");
    expect(adaptMfa(null)).toBe("No disponible");
    expect(adaptMfa({ enabled: true, status: "CONFIRMED", mfa: [] })).toBe("Sin activar");
    expect(adaptMfa({ enabled: true, status: "CONFIRMED", mfa: ["SMS_MFA"] })).toBe("Activa, por SMS");
  });

  it("una invitación es una fila «Invitación pendiente»", () => {
    expect(
      adaptInvitation({
        uuid: "i-1",
        organization: "o-1",
        organization_name: "Norvia Distribución",
        email: "nuevo@example.com",
        role: "OPERATOR",
        expires_at: at(11, 2, 10, 0),
        created_at: at(10, 26, 10, 0),
      }),
    ).toMatchObject({
      id: "i-1",
      name: "",
      email: "nuevo@example.com",
      status: "Invitación pendiente",
      joined: "Invitado el 26 oct 2026",
      last: "Nunca",
      orgs: [{ orgId: "o-1", role: "Operario", note: "Caduca el 2 nov 2026" }],
      action: { label: "Reenviar invitación", kind: "resend-invite" },
    });
  });
});

describe("adaptInvoice", () => {
  const invoice: ApiInvoice = {
    uuid: "f-1",
    code: "FAC-2026-1342",
    organization: "o-1",
    organization_name: "Transportes Ferrán",
    organization_code: "ORG-0466",
    issued_on: "2026-10-20",
    amount: "149.00",
    status: "RETRYING",
    failure_reason: "Tarjeta caducada",
    attempts: 2,
    next_attempt_on: "2026-10-28",
    note: "",
  };

  it("pasa el importe a número y guarda la fecha ISO del siguiente intento", () => {
    expect(adaptInvoice(invoice)).toEqual({
      id: "f-1",
      code: "FAC-2026-1342",
      date: "20 oct",
      org: "Transportes Ferrán",
      orgId: "o-1",
      orgNote: "ORG-0466",
      amount: 149,
      reason: "Tarjeta caducada",
      note: "",
      attempts: 2,
      next: "28 oct",
      nextOn: "2026-10-28",
      status: "Reintentando",
    });
  });

  it("sin siguiente intento", () => {
    expect(adaptInvoice({ ...invoice, status: "FAILED", next_attempt_on: null })).toMatchObject({
      status: "Fallida",
      next: "",
      nextOn: null,
    });
  });
});

describe("auditoría", () => {
  const event = (extra: Partial<ApiAuditEvent>): ApiAuditEvent => ({
    uuid: "e-1",
    seq: 1,
    occurred_at: at(10, 23, 17, 15),
    actor: { uuid: "s-1", name: "Sara Llorente" },
    organization: "o-1",
    organization_name: "Logística Duero",
    type: "PLAN",
    action: "plan.changed",
    target_ref: "PROFESSIONAL>ENTERPRISE",
    reason: "Quieren probar",
    ticket: "",
    person: null,
    support: null,
    ...extra,
  });

  it("evento con frase, día, hora y antigüedad", () => {
    expect(adaptAuditEvent(event({}), now)).toEqual({
      name: "Sara Llorente",
      action: "cambió el plan de Profesional a Empresa",
      org: "Logística Duero",
      orgId: "o-1",
      type: "Plan",
      day: "Viernes 23 de octubre",
      time: "17:15",
      age: 3,
      mode: "",
      extra: "",
      ticket: "",
      reason: "Quieren probar",
    });
  });

  it("soporte: solo lectura, con la duración y la persona", () => {
    const e = adaptAuditEvent(
      event({
        type: "SUPPORT",
        action: "support.session_started",
        ticket: "SOP-2291",
        person: { uuid: "u", name: "Lucía Martín", email: "lucia@example.com" },
        support: { minutes: 30, active: false },
      }),
      now,
    );
    expect(e).toMatchObject({
      action: "entró como soporte con la vista de Lucía Martín",
      type: "Soporte",
      mode: "Solo lectura",
      extra: "30 min",
      ticket: "SOP-2291",
    });
  });

  it.each([
    ["security.mfa_reset", "restableció la verificación en dos pasos de a@x.es"],
    ["security.blocked", "bloqueó el acceso de a@x.es"],
    ["account.suspended", "suspendió la organización"],
    ["algo.raro", "algo.raro"],
  ])("frase de %s", (action, phrase) => {
    const e = event({ action, person: { uuid: "u", name: "A", email: "a@x.es" } });
    expect(adaptAuditEvent(e, now).action).toBe(phrase);
  });

  it("acción del equipo con su consulta de auditoría", () => {
    const t = adaptTeamAction(
      event({
        occurred_at: at(10, 26, 12, 8),
        action: "support.session_started",
        ticket: "SOP-2291",
        person: { uuid: "u", name: "Lucía", email: "l@x.es" },
        support: { minutes: 30, active: true },
      }),
      now,
    );
    expect(t).toEqual({
      name: "Sara Llorente",
      action: "entró como soporte con la vista de Lucía en Logística Duero",
      meta: "Solo lectura, hace 12 min",
      auditQuery: "SOP-2291",
    });
    expect(adaptTeamAction(event({ organization_name: null }), now).auditQuery).toBe("");
  });

  it("sin actor sale «Estiba»", () => {
    expect(adaptAuditEvent(event({ actor: null }), now).name).toBe("Estiba");
  });
});

describe("usuario y catálogo", () => {
  it("adaptMe: roles, etiqueta y preferencias", () => {
    const { staff, preferences } = adaptMe({
      ...manager,
      roles: ["staff:billing", "staff:support"],
      preferences: { theme: "dark", search_organizations: true, search_people: false, search_invoices: true },
    });
    expect(staff).toEqual({
      id: "m-1",
      name: "Óscar Pita",
      email: "oscar@example.com",
      roles: ["staff:billing", "staff:support"],
      role: "Cobros, Soporte",
    });
    expect(preferences).toEqual({
      theme: "dark",
      search: { organizations: true, people: false, invoices: true },
    });
  });

  it("adaptCatalog: planes, gestores, fin de prueba y duraciones", () => {
    const c = adaptCatalog(
      {
        plans: [{ code: "BASIC", warehouses: 1, people: 5, price: 49 }],
        provinces: ["Madrid"],
        trial_days: 14,
        owner_transfer_days: 7,
        support_minutes: [15, 30, 60],
        account_managers: [manager],
      },
      now,
    );
    expect(c.organizationCatalog).toEqual({
      plans: [{ name: "Básico", warehouses: 1, people: 5, price: 49 }],
      provinces: ["Madrid"],
      trialEnds: "9 nov",
    });
    expect(c.accountManagers).toEqual([{ id: "m-1", name: "Óscar Pita", email: "oscar@example.com" }]);
    expect(c.ownerTransferDays).toBe(7);
    expect(c.supportDurations.map((d) => d.label)).toEqual(["15 min", "30 min", "1 h"]);
  });
});

describe("attention", () => {
  const record = (o: Partial<ApiOrganization>) => adaptOrganization(org(o), now);

  it("junta cobros fallidos, suspendidas y pruebas que terminan en 7 días o menos", () => {
    const orgs = [
      record({ uuid: "a", name: "Activa" }),
      record({ uuid: "b", name: "Frío Levante", status: "SUSPENDED" }),
      record({ uuid: "c", name: "Prueba corta", status: "TRIAL", trial_ends_on: "2026-10-30" }),
      record({ uuid: "d", name: "Prueba larga", status: "TRIAL", trial_ends_on: "2026-11-20" }),
      record({ uuid: "e", name: "Prueba vencida", status: "TRIAL", trial_ends_on: "2026-10-20" }),
    ];
    const invoices = [
      adaptInvoice({
        uuid: "f", code: "F-1", organization: "x", organization_name: "Ferrán", organization_code: "ORG-1",
        issued_on: "2026-10-01", amount: "10", status: "FAILED", failure_reason: "", attempts: 1,
        next_attempt_on: null, note: "",
      }),
      adaptInvoice({
        uuid: "g", code: "F-2", organization: "y", organization_name: "Pagadora", organization_code: "ORG-2",
        issued_on: "2026-10-01", amount: "10", status: "PAID", failure_reason: "", attempts: 0,
        next_attempt_on: null, note: "",
      }),
    ];
    const items = attention(orgs, invoices, now);
    expect(items.map((i) => i.title)).toEqual([
      "Cobro fallido de Ferrán",
      "Frío Levante está suspendida",
      "La prueba de Prueba corta termina el 30 oct",
    ]);
    expect(items[0]).toMatchObject({ detail: "Sin motivo indicado. Va 1 intento.", to: "/billing" });
    expect(items[2]).toMatchObject({ detail: "Quedan 4 días. Lleva la cuenta Óscar Pita.", to: "/organizations/c" });
  });

  it("las demos activas de Inicio no incluyen pruebas ya vencidas", () => {
    const orgs = [
      record({ uuid: "e", name: "Prueba vencida", status: "TRIAL", trial_ends_on: "2026-10-20" }),
      record({ uuid: "c", name: "Prueba corta", status: "TRIAL", trial_ends_on: "2026-10-30" }),
    ];
    expect(buildDashboard(orgs, [], now).trials.map((t) => t.orgId)).toEqual(["c"]);
  });
});
