import { afterEach, describe, expect, it, vi } from "vitest";
import { globalSearch, organizationTrail } from "./filters";
import {
  BILLING_FIELDS,
  BillingFieldError,
  OrganizationFieldError,
  billingAddress,
  isBillingComplete,
  validateBillingDetails,
  isCif,
  isEmail,
  matchesOrganizationName,
  suspendBlockedMessage,
  nextOrganizationCode,
  normalizeCif,
  planShortfall,
  validateOrganization,
  validateOwnerChange,
  validatePlanChange,
} from "./organizationForm";
import { ORG, UNKNOWN_ID } from "./testIds";
import { isUuid } from "./uuid";
import type { NewOrganizationInput } from "../types";

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

const valid: NewOrganizationInput = {
  name: "Aceites del Sur",
  cif: " b12 345678 ",
  province: "Jaén",
  plan: "Profesional",
  start: "En prueba",
  owner: "Óscar Pita",
  adminName: "Rosa Mena",
  adminEmail: "rosa@aceites.example",
};

const catalog = {
  plans: [
    { name: "Básico", warehouses: 1, people: 5, price: 49 },
    { name: "Profesional", warehouses: 3, people: 10, price: 149 },
    { name: "Empresa", warehouses: 10, people: 50, price: 449 },
  ] as const,
  provinces: ["Jaén", "Madrid"],
};

const check = (change: Partial<NewOrganizationInput>) =>
  validateOrganization({ ...valid, ...change }, { ...catalog, plans: [...catalog.plans] }, [
    "Óscar Pita",
    "Sara Llorente",
  ]);

describe("validación de organización", () => {
  it("normaliza el CIF a mayúsculas y sin espacios", () => {
    expect(normalizeCif(" b 1234 5678 ")).toBe("B12345678");
    expect(isCif("B12345678")).toBe(true);
    expect(isCif("B1234567X")).toBe(true);
    expect(isCif("12345678B")).toBe(false);
    expect(isCif("B1234567")).toBe(false);
  });

  it("reconoce correos con forma básica", () => {
    expect(isEmail("a@b.es")).toBe(true);
    expect(isEmail("a@b")).toBe(false);
    expect(isEmail("a b@c.es")).toBe(false);
  });

  it("acepta un formulario completo", () => {
    expect(check({})).toEqual({});
  });

  it.each([
    ["name", { name: "  " }],
    ["cif", { cif: "" }],
    ["cif", { cif: "ABC" }],
    ["province", { province: "" }],
    ["province", { province: "Mordor" }],
    ["owner", { owner: "" }],
    ["owner", { owner: "Alguien" }],
    ["adminName", { adminName: " " }],
    ["adminEmail", { adminEmail: "" }],
    ["adminEmail", { adminEmail: "rosa" }],
  ] as [keyof NewOrganizationInput, Partial<NewOrganizationInput>][])(
    "rechaza %s inválido",
    (field, change) => {
      expect(Object.keys(check(change))).toEqual([field]);
    },
  );

  it("el código siguiente es el mayor más uno", () => {
    expect(nextOrganizationCode(["ORG-0412", "ORG-0749", "X"])).toBe("ORG-0750");
    expect(nextOrganizationCode([])).toBe("ORG-0001");
  });

  it("el error lleva el primer campo afectado", () => {
    const error = new OrganizationFieldError({ cif: "x", adminEmail: "y" });
    expect(error.field).toBe("cif");
  });
});

describe("createOrganization", () => {
  const stored = new Map<string, string>();
  const boot = async (saved?: string) => {
    stored.clear();
    if (saved) stored.set("estiba-backoffice-v3", saved);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
    vi.resetModules();
    return import("./backoffice");
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("todas las organizaciones de las semillas tienen gestor", async () => {
    const { backofficeConsumer } = await boot();
    for (const o of backofficeConsumer.getSnapshot().organizations)
      expect(o.owner.trim()).not.toBe("");
  });

  it("crea la organización con código, límites, totales, auditoría y acción", async () => {
    const { backofficeConsumer } = await boot();
    const before = backofficeConsumer.getSnapshot();
    const created = await backofficeConsumer.createOrganization(valid);
    const after = backofficeConsumer.getSnapshot();

    expect(created.id).toMatch(UUID_V4);
    expect(created.code).toBe("ORG-0750");
    expect(Object.values(ORG)).not.toContain(created.id);
    expect(after.organizations[0]).toEqual(created);
    expect(created).toMatchObject({
      name: "Aceites del Sur",
      cif: "B12345678",
      plan: "Profesional",
      status: "En prueba",
      warehouses: 0,
      people: 1,
      maxWh: 3,
      maxPeople: 10,
      owner: "Óscar Pita",
      last: "Ahora",
      planNote: `Prueba hasta el ${after.organizationCatalog.trialEnds}`,
    });
    expect(after.organizationTotals.Todas).toBe(before.organizationTotals.Todas + 1);
    expect(after.organizationTotals["En prueba"]).toBe(
      before.organizationTotals["En prueba"] + 1,
    );
    expect(after.organizationTotals.Activa).toBe(before.organizationTotals.Activa);

    expect(after.events[0]).toMatchObject({
      name: before.currentStaff.name,
      type: "Cuenta",
      age: 0,
      orgId: created.id,
    });
    expect(after.events[0].action).toContain("creó la organización");
    expect(after.teamActions[0]).toMatchObject({
      name: before.currentStaff.name,
      auditQuery: "Aceites del Sur",
    });
    expect(
      after.events.some((e) => e.org.includes(after.teamActions[0].auditQuery)),
    ).toBe(true);
  });

  it("cada alta recibe un UUID válido y el siguiente código ORG-####", async () => {
    const { backofficeConsumer } = await boot();
    const first = await backofficeConsumer.createOrganization(valid);
    const second = await backofficeConsumer.createOrganization({
      ...valid,
      name: "Aceites del Norte",
      cif: "B12345679",
    });
    expect(isUuid(first.id)).toBe(true);
    expect(isUuid(second.id)).toBe(true);
    expect(first.id).not.toBe(second.id);
    expect(first.code).toBe("ORG-0750");
    expect(second.code).toBe("ORG-0751");
    const { organizations, events } = backofficeConsumer.getSnapshot();
    expect(new Set(organizations.map((o) => o.id)).size).toBe(organizations.length);
    expect(events[0].orgId).toBe(second.id);
  });

  it("sin crypto.randomUUID, el alta usa el respaldo y sigue siendo un UUID v4", async () => {
    vi.stubGlobal("crypto", {});
    const { backofficeConsumer } = await boot();
    const created = await backofficeConsumer.createOrganization(valid);
    expect(created.id).toMatch(UUID_V4);
    expect(created.code).toBe("ORG-0750");
  });

  it("los UUID de las semillas son fijos y cada código tiene el suyo", async () => {
    const { organizations } = (await boot()).backofficeConsumer.getSnapshot();
    expect(Object.fromEntries(organizations.map((o) => [o.code, o.id]))).toEqual(ORG);
  });

  it("una organización activa sube el total de activas y no lleva nota de prueba", async () => {
    const { backofficeConsumer } = await boot();
    const before = backofficeConsumer.getSnapshot().organizationTotals;
    const created = await backofficeConsumer.createOrganization({ ...valid, start: "Activa" });
    const after = backofficeConsumer.getSnapshot().organizationTotals;
    expect(created.planNote).toBe("");
    expect(after.Activa).toBe(before.Activa + 1);
    expect(after["En prueba"]).toBe(before["En prueba"]);
  });

  it("el buscador global encuentra la organización nueva", async () => {
    const { backofficeConsumer } = await boot();
    await backofficeConsumer.createOrganization(valid);
    const state = backofficeConsumer.getSnapshot();
    const results = globalSearch("aceites del sur", state);
    const { id } = state.organizations[0];
    expect(results.some((r) => r.to === `/organizations/${id}`)).toBe(true);
  });

  it("rechaza un CIF duplicado en su campo, aunque cambie el formato", async () => {
    const { backofficeConsumer } = await boot();
    const taken = backofficeConsumer.getSnapshot().organizations[0].cif;
    const error = await backofficeConsumer
      .createOrganization({ ...valid, cif: taken.toLowerCase() })
      .catch((e) => e);
    expect(error.name).toBe("OrganizationFieldError");
    expect(error.field).toBe("cif");
    expect(backofficeConsumer.getSnapshot().organizations).toHaveLength(14);
    expect(stored.size).toBe(0);
  });

  it("todo gestor del catálogo tiene correo y todo owner está en el catálogo", async () => {
    const { accountManagers, organizations } = (await boot()).backofficeConsumer.getSnapshot();
    for (const m of accountManagers) expect(m.email).toMatch(/^[^\s@]+@[^\s@]+\.[^\s@]+$/);
    expect(accountManagers.map((m) => m.email)).toEqual(
      expect.arrayContaining(["sara.llorente@example.com", "oscar.pita@example.com"]),
    );
    const names = accountManagers.map((m) => m.name);
    for (const o of organizations) expect(names).toContain(o.owner);
  });

  it("rechaza un gestor que no está en el catálogo", async () => {
    const { backofficeConsumer } = await boot();
    const error = await backofficeConsumer
      .createOrganization({ ...valid, owner: "Ana Nadie" })
      .catch((e) => e);
    expect(error.field).toBe("owner");
  });

  it("rechaza en el consumer una organización sin gestor", async () => {
    const { backofficeConsumer } = await boot();
    const error = await backofficeConsumer
      .createOrganization({ ...valid, owner: "" })
      .catch((e) => e);
    expect(error.name).toBe("OrganizationFieldError");
    expect(error.field).toBe("owner");
  });

  it("guarda solo lo creado y lo recupera al arrancar", async () => {
    const first = await boot();
    await first.backofficeConsumer.createOrganization(valid);
    const saved = JSON.parse(stored.get("estiba-backoffice-v3")!);
    expect(Object.keys(saved).sort()).toEqual([
      "changeLog",
      "createdOrganizations",
      "orgNotesById",
      "organizationChanges",
      "personChanges",
      "personLog",
      "preferences",
    ]);
    expect(saved.createdOrganizations).toHaveLength(1);

    const second = await boot(stored.get("estiba-backoffice-v3"));
    const state = second.backofficeConsumer.getSnapshot();
    expect(state.organizations[0].name).toBe("Aceites del Sur");
    expect(state.organizations).toHaveLength(15);
    expect(state.organizationTotals.Todas).toBe(152);
    expect(state.events[0].orgId).toBe(state.organizations[0].id);
    expect(state.organizations[0].code).toBe("ORG-0750");
    expect(state.teamActions[0].auditQuery).toBe("Aceites del Sur");
  });

  it("no duplica una organización guardada ya presente", async () => {
    const first = await boot();
    await first.backofficeConsumer.createOrganization(valid);
    const raw = stored.get("estiba-backoffice-v3")!;
    const entry = JSON.parse(raw).createdOrganizations[0];
    const doubled = JSON.stringify({ createdOrganizations: [entry, entry] });
    const second = await boot(doubled);
    expect(second.backofficeConsumer.getSnapshot().organizations).toHaveLength(15);
  });

  it("la lectura defensiva descarta lo guardado sin forma o sin gestor", async () => {
    const first = await boot();
    await first.backofficeConsumer.createOrganization(valid);
    const entry = JSON.parse(stored.get("estiba-backoffice-v3")!).createdOrganizations[0];
    const noOwner = structuredClone(entry);
    noOwner.organization.owner = "";
    const broken = structuredClone(entry);
    broken.organization.plan = "Oro";
    const noEvent = { organization: entry.organization };

    for (const createdOrganizations of [
      [noOwner],
      [broken],
      [noEvent, null, 7, "x"],
      "texto",
      { a: 1 },
    ]) {
      const second = await boot(JSON.stringify({ createdOrganizations }));
      const state = second.backofficeConsumer.getSnapshot();
      expect(state.organizations).toHaveLength(14);
      expect(state.organizationTotals.Todas).toBe(151);
    }
  });

  it("las semillas no quedan congeladas", async () => {
    const first = await boot();
    await first.backofficeConsumer.createOrganization(valid);
    const saved = JSON.parse(stored.get("estiba-backoffice-v3")!);
    expect(saved.organizations).toBeUndefined();
    expect(saved.events).toBeUndefined();
  });
});

describe("validación de cambios de plan y gestor", () => {
  const plans = catalog.plans.map((p) => ({ ...p }));
  const org = { plan: "Profesional" as const, warehouses: 4, people: 9, owner: "Ana" };

  it("explica por qué un plan no cubre el uso", () => {
    expect(planShortfall(org, plans[1])).toBe(
      "Usan 4 almacenes y este plan permite 3",
    );
    expect(planShortfall(org, plans[0])).toBe(
      "Usan 4 almacenes y este plan permite 1. Usan 9 personas y este plan permite 5",
    );
    expect(planShortfall(org, plans[2])).toBe("");
  });

  it("exige motivo y un plan distinto que cubra el uso", () => {
    expect(validatePlanChange(org, "Empresa", " ", { plans })).toEqual({
      reason: "Indica el motivo. Queda en Auditoría.",
    });
    expect(validatePlanChange(org, "Empresa", "Crece", { plans })).toEqual({});
    expect(Object.keys(validatePlanChange(org, "Profesional", "x", { plans }))).toEqual(["plan"]);
    expect(Object.keys(validatePlanChange(org, "Oro", "x", { plans }))).toEqual(["plan"]);
    expect(validatePlanChange({ ...org, plan: "Empresa" }, "Básico", "x", { plans }).plan).toContain(
      "este plan permite 1",
    );
  });

  it("el gestor debe ser otro de la lista", () => {
    const managers = ["Ana", "Óscar"];
    expect(validateOwnerChange(org, "Óscar", managers)).toEqual({});
    expect(Object.keys(validateOwnerChange(org, "", managers))).toEqual(["owner"]);
    expect(Object.keys(validateOwnerChange(org, "Ana", managers))).toEqual(["owner"]);
    expect(Object.keys(validateOwnerChange(org, "Nadie", managers))).toEqual(["owner"]);
  });
});

describe("cambios de plan y gestor", () => {
  const stored = new Map<string, string>();
  const boot = async (saved?: string) => {
    stored.clear();
    if (saved) stored.set("estiba-backoffice-v3", saved);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
    vi.resetModules();
    return import("./backoffice");
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("cambia el plan, los límites y deja auditoría y acción", async () => {
    const { backofficeConsumer: c } = await boot();
    const before = c.getSnapshot();
    const changed = await c.changeOrganizationPlan(ORG["ORG-0377"], "Empresa", " Crece ");
    expect(changed).toMatchObject({ plan: "Empresa", maxWh: 10, maxPeople: 50 });
    const after = c.getSnapshot();
    expect(after.organizations.find((o) => o.id === ORG["ORG-0377"])).toMatchObject({
      plan: "Empresa",
      maxWh: 10,
    });
    expect(after.events[0]).toMatchObject({
      type: "Plan",
      age: 0,
      orgId: ORG["ORG-0377"],
      name: before.currentStaff.name,
      reason: "Crece",
    });
    expect(after.auditTotal30Days).toBe(before.auditTotal30Days + 1);
    expect(after.teamActions[0]).toMatchObject({ auditQuery: "Agroval Cooperativa" });
    expect(after.events.some((e) => e.org.includes(after.teamActions[0].auditQuery))).toBe(true);
  });

  it("rechaza un plan que no cubre el uso, el actual y un motivo vacío sin guardar", async () => {
    const { backofficeConsumer: c } = await boot();
    const low = await c.changeOrganizationPlan(ORG["ORG-0412"], "Básico", "x").catch((e) => e);
    expect(low.name).toBe("ChangeFieldError");
    expect(low.field).toBe("plan");
    const same = await c.changeOrganizationPlan(ORG["ORG-0412"], "Empresa", "x").catch((e) => e);
    expect(same.field).toBe("plan");
    const noReason = await c.changeOrganizationPlan(ORG["ORG-0377"], "Empresa", " ").catch((e) => e);
    expect(noReason.field).toBe("reason");
    expect(stored.size).toBe(0);
    expect(c.getSnapshot().organizations.find((o) => o.id === ORG["ORG-0412"])!.plan).toBe("Empresa");
  });

  it("solicitar traspaso deja el gestor actual y guarda el pendiente", async () => {
    const { backofficeConsumer: c } = await boot();
    const state = c.getSnapshot();
    const owner = state.organizations.find((o) => o.id === ORG["ORG-0412"])!.owner;
    const other = state.accountManagers.find((m) => m.name !== owner)!.name;
    const requested = await c.requestOwnerTransfer(ORG["ORG-0412"], other, " Vacaciones ");
    expect(requested.owner).toBe(owner);
    expect(requested.transfer).toEqual({
      to: other,
      requestedBy: state.currentStaff.name,
      reason: "Vacaciones",
      requestedOn: "26 oct",
      deadline: "2 nov",
    });
    const after = c.getSnapshot();
    expect(after.events[0]).toMatchObject({ type: "Cuenta", age: 0, orgId: ORG["ORG-0412"], reason: "Vacaciones" });
    expect(after.events[0].action).toContain("solicitó el traspaso");
    expect(after.teamActions[0].auditQuery).toBe("Norvia Distribución");
    const twice = await c.requestOwnerTransfer(ORG["ORG-0412"], other, "").catch((e) => e);
    expect(twice.message).toContain("traspaso pendiente");
    const same = await c.requestOwnerTransfer(ORG["ORG-0377"], state.organizations.find((o) => o.id === ORG["ORG-0377"])!.owner, "").catch((e) => e);
    expect(same.field).toBe("owner");
    const unknown = await c.requestOwnerTransfer(ORG["ORG-0377"], "Nadie", "").catch((e) => e);
    expect(unknown.field).toBe("owner");
    await expect(c.requestOwnerTransfer(UNKNOWN_ID, other, "")).rejects.toThrow();
  });

  it("cancelar el traspaso lo retira y lo registra", async () => {
    const { backofficeConsumer: c } = await boot();
    const owner = c.getSnapshot().organizations.find((o) => o.id === ORG["ORG-0412"])!.owner;
    const other = c.getSnapshot().accountManagers.find((m) => m.name !== owner)!.name;
    await expect(c.cancelOwnerTransfer(ORG["ORG-0412"])).rejects.toThrow();
    await c.requestOwnerTransfer(ORG["ORG-0412"], other, "");
    const cancelled = await c.cancelOwnerTransfer(ORG["ORG-0412"]);
    expect(cancelled.transfer).toBeUndefined();
    expect(cancelled.owner).toBe(owner);
    const after = c.getSnapshot();
    expect(after.events[0].action).toContain("canceló el traspaso");
    expect(after.organizationChanges[ORG["ORG-0412"]]).toBeUndefined();
  });

  it("el traspaso pendiente sobrevive a recargar y la cancelación también", async () => {
    const first = await boot();
    const c = first.backofficeConsumer;
    const owner = c.getSnapshot().organizations.find((o) => o.id === ORG["ORG-0412"])!.owner;
    const other = c.getSnapshot().accountManagers.find((m) => m.name !== owner)!.name;
    await c.requestOwnerTransfer(ORG["ORG-0412"], other, "Baja médica");
    const raw = stored.get("estiba-backoffice-v3")!;
    expect(JSON.parse(raw).organizationChanges[ORG["ORG-0412"]].transfer.to).toBe(other);
    const reloaded = (await boot(raw)).backofficeConsumer;
    const org = reloaded.getSnapshot().organizations.find((o) => o.id === ORG["ORG-0412"])!;
    expect(org.owner).toBe(owner);
    expect(org.transfer).toMatchObject({ to: other, reason: "Baja médica", deadline: "2 nov" });
    expect(reloaded.getSnapshot().events[0].action).toContain("solicitó el traspaso");
    await reloaded.cancelOwnerTransfer(ORG["ORG-0412"]);
    const again = (await boot(stored.get("estiba-backoffice-v3")!)).backofficeConsumer.getSnapshot();
    expect(again.organizations.find((o) => o.id === ORG["ORG-0412"])!.transfer).toBeUndefined();
  });

  it("descarta traspasos guardados malformados o al gestor actual", async () => {
    const owner = (await boot()).backofficeConsumer
      .getSnapshot().organizations.find((o) => o.id === ORG["ORG-0412"])!.owner;
    const bad = [
      { to: "Nadie", requestedBy: "x", reason: "", requestedOn: "26 oct", deadline: "2 nov" },
      { to: owner, requestedBy: "x", reason: "", requestedOn: "26 oct", deadline: "2 nov" },
      { to: "Óscar Pita", requestedBy: 3, reason: "", requestedOn: "26 oct", deadline: "2 nov" },
      "texto",
    ];
    for (const transfer of bad) {
      const org = (
        await boot(JSON.stringify({ organizationChanges: { [ORG["ORG-0412"]]: { transfer } } }))
      ).backofficeConsumer.getSnapshot().organizations.find((o) => o.id === ORG["ORG-0412"])!;
      expect(org.transfer).toBeUndefined();
    }
  });

  it("los cambios sobre semillas sobreviven a recargar sin congelar las semillas", async () => {
    const first = await boot();
    await first.backofficeConsumer.changeOrganizationPlan(ORG["ORG-0377"], "Empresa", "Crece");
    const raw = stored.get("estiba-backoffice-v3")!;
    const saved = JSON.parse(raw);
    expect(saved.organizations).toBeUndefined();
    expect(saved.organizationChanges[ORG["ORG-0377"]]).toEqual({
      plan: "Empresa",
      maxWh: 10,
      maxPeople: 50,
    });
    expect(saved.changeLog).toHaveLength(1);

    const state = (await boot(raw)).backofficeConsumer.getSnapshot();
    expect(state.organizations.find((o) => o.id === ORG["ORG-0377"])).toMatchObject({
      plan: "Empresa",
      maxWh: 10,
      maxPeople: 50,
    });
    expect(state.events[0]).toMatchObject({ type: "Plan", orgId: ORG["ORG-0377"] });
    expect(state.teamActions[0].auditQuery).toBe("Agroval Cooperativa");
    expect(state.organizationTotals.Todas).toBe(151);
  });

  it("un cambio sobre una organización creada también se recupera", async () => {
    const first = await boot();
    const created = await first.backofficeConsumer.createOrganization(valid);
    await first.backofficeConsumer.changeOrganizationPlan(created.id, "Empresa", "Sube");
    const state = (await boot(stored.get("estiba-backoffice-v3"))).backofficeConsumer.getSnapshot();
    expect(state.organizations[0]).toMatchObject({ id: created.id, plan: "Empresa", maxWh: 10 });
    expect(state.events.filter((e) => e.orgId === created.id)).toHaveLength(2);
  });

  it("la lectura defensiva descarta cambios y rastros sin forma", async () => {
    const entry = (await (async () => {
      const first = await boot();
      await first.backofficeConsumer.changeOrganizationPlan(ORG["ORG-0377"], "Empresa", "x");
      return JSON.parse(stored.get("estiba-backoffice-v3")!).changeLog[0];
    })());
    const bad = [
      { organizationChanges: { [ORG["ORG-0377"]]: { plan: "Oro", maxWh: 1, maxPeople: 1 } } },
      { organizationChanges: { [ORG["ORG-0377"]]: { plan: "Empresa", maxWh: -1, maxPeople: 1 } } },
      { organizationChanges: { [ORG["ORG-0377"]]: { owner: " " } } },
      { organizationChanges: ["x"] },
      { organizationChanges: { [ORG["ORG-0377"]]: null, [UNKNOWN_ID]: { owner: "Ana" } } },
      { changeLog: [null, 3, { orgId: ORG["ORG-0377"] }, { ...entry, orgId: UNKNOWN_ID }] },
      { changeLog: "texto" },
    ];
    for (const saved of bad) {
      const state = (await boot(JSON.stringify(saved))).backofficeConsumer.getSnapshot();
      expect(state.organizations.find((o) => o.id === ORG["ORG-0377"])).toMatchObject({
        plan: "Profesional",
        maxWh: 3,
      });
      expect(state.changeLog).toHaveLength(0);
      expect(state.events[0].orgId).not.toBe(UNKNOWN_ID);
    }
  });
});

describe("suspender y exportar", () => {
  const stored = new Map<string, string>();
  const boot = async (saved?: string) => {
    stored.clear();
    if (saved) stored.set("estiba-backoffice-v3", saved);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
    vi.resetModules();
    return import("./backoffice");
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("compara el nombre sin mayúsculas ni acentos", () => {
    expect(matchesOrganizationName("  norvia  distribucion ", "Norvia Distribución")).toBe(true);
    expect(matchesOrganizationName("Norvia", "Norvia Distribución")).toBe(false);
    expect(matchesOrganizationName("", "")).toBe(false);
  });

  it("explica por qué no se puede suspender", () => {
    expect(suspendBlockedMessage("Activa")).toBe("");
    expect(suspendBlockedMessage("Suspendida")).toMatch(/ya está suspendida/);
    expect(suspendBlockedMessage("Baja")).toMatch(/de baja/);
  });

  it("lo registrado aparece en la actividad de esa organización, también tras recargar", async () => {
    const first = await boot();
    await first.backofficeConsumer.suspendOrganization(ORG["ORG-0412"], "Impago reiterado.");
    await first.backofficeConsumer.requestOrganizationExport(ORG["ORG-0377"]);

    const second = await boot(stored.get("estiba-backoffice-v3"));
    const { changeLog } = second.backofficeConsumer.getSnapshot();
    expect(organizationTrail(changeLog, ORG["ORG-0412"])).toEqual([
      {
        who: "Irene Campos",
        staffIcon: "shield",
        text: [", del equipo de Estiba, suspendió la organización"],
        meta: "Impago reiterado. Hoy a las 12:20",
      },
    ]);
    expect(organizationTrail(changeLog, ORG["ORG-0377"])[0].meta).toBe("Hoy a las 12:20");
    expect(organizationTrail(changeLog, ORG["ORG-0341"])).toEqual([]);
  });

  it("suspende, ajusta totales y deja auditoría y acción", async () => {
    const { backofficeConsumer: c } = await boot();
    const before = c.getSnapshot();
    const changed = await c.suspendOrganization(ORG["ORG-0412"], " Impago reiterado ");
    expect(changed.status).toBe("Suspendida");
    const after = c.getSnapshot();
    expect(after.organizationTotals.Activa).toBe(before.organizationTotals.Activa - 1);
    expect(after.organizationTotals.Suspendida).toBe(before.organizationTotals.Suspendida + 1);
    expect(after.organizationTotals.Todas).toBe(before.organizationTotals.Todas);
    expect(after.events[0]).toMatchObject({
      type: "Cuenta",
      age: 0,
      orgId: ORG["ORG-0412"],
      name: after.currentStaff.name,
      reason: "Impago reiterado",
    });
    expect(after.teamActions[0].auditQuery).toBe("Norvia Distribución");
    expect(after.auditTotal30Days).toBe(before.auditTotal30Days + 1);
  });

  it("rechaza sin motivo, ya suspendida o de baja, sin guardar", async () => {
    const { backofficeConsumer: c } = await boot();
    const noReason = await c.suspendOrganization(ORG["ORG-0412"], "  ").catch((e) => e);
    expect(noReason.field).toBe("reason");
    await expect(c.suspendOrganization(ORG["ORG-0219"], "x")).rejects.toThrow(/ya está suspendida/);
    await expect(c.suspendOrganization(ORG["ORG-0184"], "x")).rejects.toThrow(/de baja/);
    await expect(c.suspendOrganization(UNKNOWN_ID, "x")).rejects.toThrow();
    expect(c.getSnapshot().organizations.find((o) => o.id === ORG["ORG-0412"])!.status).toBe("Activa");
    expect(stored.size).toBe(0);
  });

  it("la suspensión sobrevive a recargar sin duplicar totales", async () => {
    const first = await boot();
    await first.backofficeConsumer.suspendOrganization(ORG["ORG-0412"], "Motivo");
    const raw = stored.get("estiba-backoffice-v3")!;
    expect(JSON.parse(raw).organizationChanges[ORG["ORG-0412"]]).toEqual({ status: "Suspendida" });
    const state = (await boot(raw)).backofficeConsumer.getSnapshot();
    expect(state.organizations.find((o) => o.id === ORG["ORG-0412"])!.status).toBe("Suspendida");
    expect(state.organizationTotals).toMatchObject({ Activa: 119, Suspendida: 3, Todas: 151 });
    expect(state.events[0]).toMatchObject({ type: "Cuenta", orgId: ORG["ORG-0412"] });
  });

  it("suspender o cambiar una organización creada no altera lo guardado como creado", async () => {
    const first = await boot();
    const created = await first.backofficeConsumer.createOrganization(valid);
    await first.backofficeConsumer.requestOwnerTransfer(created.id, "Sara Llorente", "");
    await first.backofficeConsumer.suspendOrganization(created.id, "Motivo");
    const raw = stored.get("estiba-backoffice-v3")!;
    expect(JSON.parse(raw).createdOrganizations[0].organization).toMatchObject({
      owner: valid.owner,
      status: "En prueba",
    });
    const state = (await boot(raw)).backofficeConsumer.getSnapshot();
    expect(state.organizations[0]).toMatchObject({ id: created.id, status: "Suspendida" });
    expect(state.organizationTotals).toMatchObject({ Suspendida: 3, Todas: 152 });
  });

  it("descarta estados guardados que no son una suspensión", async () => {
    const state = (
      await boot(JSON.stringify({ organizationChanges: { [ORG["ORG-0412"]]: { status: "Baja" } } }))
    ).backofficeConsumer.getSnapshot();
    expect(state.organizations.find((o) => o.id === ORG["ORG-0412"])!.status).toBe("Activa");
  });

  it("la exportación deja evento y devuelve el gestor real", async () => {
    const { backofficeConsumer: c } = await boot();
    const before = c.getSnapshot();
    const manager = await c.requestOrganizationExport(ORG["ORG-0738"]);
    expect(manager).toEqual({ name: "Óscar Pita", email: "oscar.pita@example.com" });
    const after = c.getSnapshot();
    expect(after.events[0]).toMatchObject({ type: "Cuenta", age: 0, orgId: ORG["ORG-0738"] });
    expect(after.events[0].action).toMatch(/exportar/);
    expect(after.teamActions[0].auditQuery).toBe("Mercado Hostelero del Sur");
    expect(after.organizations).toEqual(before.organizations);
    await expect(c.requestOrganizationExport(UNKNOWN_ID)).rejects.toThrow();
  });
});

describe("datos de facturación", () => {
  const stored = new Map<string, string>();
  const boot = async (saved?: string) => {
    stored.clear();
    if (saved) stored.set("estiba-backoffice-v3", saved);
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
    vi.resetModules();
    return import("./backoffice");
  };
  const details = {
    legalName: "Agroval Cooperativa, S. Coop. V.",
    cif: " f46 127890 ",
    address: "Camino Viejo 2",
    postalCode: "46980",
    city: "Paterna",
    province: "Valencia",
    email: "Pagos@Example.com",
    paymentMethod: "Tarjeta acabada en 4242",
  };

  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("las 14 semillas traen datos completos, coherentes y de ejemplo", async () => {
    const { backofficeConsumer: c } = await boot();
    const { organizations, organizationCatalog: catalog } = c.getSnapshot();
    expect(organizations).toHaveLength(14);
    for (const o of organizations) {
      const b = o.billingDetails;
      expect(Object.keys(b).sort()).toEqual([...BILLING_FIELDS].sort());
      expect(isBillingComplete(b), o.id).toBe(true);
      expect(validateBillingDetails(b, catalog), o.id).toEqual({});
      expect(b.cif).toBe(o.cif);
      expect(b.legalName.startsWith(`${o.name},`), o.id).toBe(true);
      expect(b.province).toBe(o.province);
      expect(b.email).toMatch(/@example\.com$/);
      expect(b.paymentMethod).toMatch(/^(Tarjeta acabada en \d{4}|Domiciliación bancaria)$/);
    }
    const norvia = organizations.find((o) => o.id === ORG["ORG-0412"])!;
    expect(billingAddress(norvia.billingDetails)).toBe(
      "Av. de la Industria 14, 28823 Coslada (Madrid)",
    );
    expect(norvia.billingDetails.paymentMethod).toBe("Tarjeta acabada en 4242");
    expect(c.getSnapshot().organizationProfiles[ORG["ORG-0412"]]).not.toHaveProperty("legalName");
  });

  it("valida cada campo obligatorio, el CIF, el correo, el código postal y la provincia", () => {
    const catalog = { provinces: ["Valencia"] };
    const empty = Object.fromEntries(BILLING_FIELDS.map((k) => [k, " "])) as typeof details;
    expect(Object.keys(validateBillingDetails(empty, catalog))).toEqual(BILLING_FIELDS);
    expect(validateBillingDetails(details, catalog)).toEqual({});
    expect(validateBillingDetails({ ...details, cif: "1234" }, catalog).cif).toBeDefined();
    expect(validateBillingDetails({ ...details, email: "a@b" }, catalog).email).toBeDefined();
    expect(validateBillingDetails({ ...details, postalCode: "4698" }, catalog).postalCode).toBeDefined();
    expect(validateBillingDetails({ ...details, province: "Oz" }, catalog).province).toBeDefined();
    expect(new BillingFieldError({ city: "x", cif: "y" }).field).toBe("cif");
  });

  it("guarda, deja auditoría y acción, persiste solo el cambio y sobrevive a recargar", async () => {
    const first = await boot();
    const before = first.backofficeConsumer.getSnapshot();
    const saved = await first.backofficeConsumer.updateBillingDetails(ORG["ORG-0377"], details);
    expect(saved.billingDetails).toEqual({
      ...details,
      cif: "F46127890",
      email: "pagos@example.com",
    });
    const after = first.backofficeConsumer.getSnapshot();
    expect(after.events[0]).toMatchObject({ type: "Cuenta", orgId: ORG["ORG-0377"], age: 0 });
    expect(after.events[0].action).toContain("datos de facturación");
    expect(after.teamActions[0].auditQuery).toBe("Agroval Cooperativa");
    expect(after.auditTotal30Days).toBe(before.auditTotal30Days + 1);
    expect(organizationTrail(after.changeLog, ORG["ORG-0377"])).toHaveLength(1);

    const raw = stored.get("estiba-backoffice-v3")!;
    const persisted = JSON.parse(raw);
    expect(Object.keys(persisted.organizationChanges[ORG["ORG-0377"]])).toEqual(["billingDetails"]);
    expect(persisted.organizations).toBeUndefined();

    const state = (await boot(raw)).backofficeConsumer.getSnapshot();
    expect(state.organizations.find((o) => o.id === ORG["ORG-0377"])!.billingDetails).toEqual(
      saved.billingDetails,
    );
    expect(state.events[0].orgId).toBe(ORG["ORG-0377"]);
    expect(state.organizationTotals.Todas).toBe(151);
  });

  it("rechaza datos inválidos o una organización inexistente sin guardar ni registrar", async () => {
    const { backofficeConsumer: c } = await boot();
    const before = c.getSnapshot();
    await expect(
      c.updateBillingDetails(ORG["ORG-0377"], { ...details, cif: "x", email: "" }),
    ).rejects.toMatchObject({ name: "BillingFieldError", field: "cif" });
    await expect(c.updateBillingDetails(UNKNOWN_ID, details)).rejects.toThrow();
    expect(c.getSnapshot()).toBe(before);
    expect(stored.size).toBe(0);
  });

  it("guardar lo mismo no registra nada", async () => {
    const { backofficeConsumer: c } = await boot();
    const org = c.getSnapshot().organizations.find((o) => o.id === ORG["ORG-0412"])!;
    await c.updateBillingDetails(ORG["ORG-0412"], { ...org.billingDetails });
    const after = c.getSnapshot();
    expect(after.changeLog).toHaveLength(0);
    expect(after.organizationChanges).toEqual({});
  });

  it("una organización creada arranca con razón social, CIF y correo del alta y sin dirección", async () => {
    const { backofficeConsumer: c } = await boot();
    const created = await c.createOrganization({ ...valid, adminEmail: " Rosa@Aceites.example " });
    expect(created.billingDetails).toEqual({
      legalName: "Aceites del Sur",
      cif: "B12345678",
      address: "",
      postalCode: "",
      city: "",
      province: "",
      email: "rosa@aceites.example",
      paymentMethod: "",
    });
    expect(isBillingComplete(created.billingDetails)).toBe(false);
    expect(billingAddress(created.billingDetails)).toBe("");

    await c.updateBillingDetails(created.id, details);
    const state = (await boot(stored.get("estiba-backoffice-v3"))).backofficeConsumer.getSnapshot();
    expect(state.organizations[0].billingDetails.address).toBe("Camino Viejo 2");
  });

  it("lo guardado antes de existir este campo se completa con los datos del alta", async () => {
    const first = await boot();
    await first.backofficeConsumer.createOrganization(valid);
    const saved = JSON.parse(stored.get("estiba-backoffice-v3")!);
    delete saved.createdOrganizations[0].organization.billingDetails;
    const state = (await boot(JSON.stringify(saved))).backofficeConsumer.getSnapshot();
    expect(state.organizations[0].billingDetails).toMatchObject({
      legalName: "Aceites del Sur",
      cif: "B12345678",
      email: "rosa@aceites.example",
      address: "",
    });
  });

  it("la lectura defensiva descarta datos de facturación sin forma", async () => {
    const { backofficeConsumer: c } = await boot();
    const seeded = c.getSnapshot().organizations.find((o) => o.id === ORG["ORG-0377"])!.billingDetails;
    const bad = [
      { ...details, cif: "mal" },
      { ...details, email: "mal" },
      { ...details, city: 4 },
      { ...details, province: "Oz" },
      { ...details, postalCode: "1" },
      { legalName: "Solo" },
      null,
      "texto",
      ["x"],
    ];
    for (const billingDetails of bad) {
      const state = (
        await boot(JSON.stringify({ organizationChanges: { [ORG["ORG-0377"]]: { billingDetails } } }))
      ).backofficeConsumer.getSnapshot();
      expect(state.organizations.find((o) => o.id === ORG["ORG-0377"])!.billingDetails).toEqual(seeded);
      expect(state.organizationChanges).toEqual({});
    }
  });
});
