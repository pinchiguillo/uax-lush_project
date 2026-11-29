import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { backofficeConsumer as c } from "./backoffice";
import { fixtureState } from "./fixtures";
import { globalSearch } from "./filters";
import {
  BILLING_FIELDS,
  BillingFieldError,
  ChangeFieldError,
  OrganizationFieldError,
  billingAddress,
  isBillingComplete,
  isCif,
  isEmail,
  matchesOrganizationName,
  normalizeCif,
  planShortfall,
  suspendBlockedMessage,
  validateBillingDetails,
  validateOrganization,
  validateOwnerChange,
  validatePlanChange,
} from "./organizationForm";
import { ApiError } from "./http";
import { ORG } from "./testIds";
import type { ApiOrganizationDetail } from "./adapters";
import type { NewOrganizationInput } from "../types";

vi.mock("./session", () => ({
  getAccessToken: async () => "token-de-prueba",
  onUnauthorized: vi.fn(),
  logout: vi.fn(),
}));

const SARA = "8c2d9e44-1b7a-4f0e-a6b3-3d5f7e9a1c22";
const OSCAR = "5b0f1f3e-6a1d-4c57-9d5e-0a3a2c8e7f10";

const valid: NewOrganizationInput = {
  name: "Aceites del Sur",
  cif: " b12 345678 ",
  province: "Jaén",
  plan: "Profesional",
  start: "En prueba",
  owner: OSCAR,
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
    OSCAR,
    SARA,
  ]);

/* ---- API simulada ---- */

/* La ficha de Norvia tal como la manda la API; cada test cambia lo que necesita. */
const detail = (change: Partial<ApiOrganizationDetail> = {}): ApiOrganizationDetail => ({
  uuid: ORG["ORG-0412"],
  code: "ORG-0412",
  name: "Norvia Distribución",
  plan: "ENTERPRISE",
  status: "ACTIVE",
  trial_ends_on: null,
  account_manager: { uuid: SARA, name: "Sara Llorente", email: "sara.llorente@example.com" },
  payment_method: "Tarjeta acabada en 4242",
  created_at: "2025-03-12T10:00:00Z",
  last_access_at: null,
  usage: { warehouses: 4, max_warehouses: 10, people: 18, max_people: 50 },
  settings: {
    legal_name: "Norvia Distribución, S.L.",
    tax_id: "B86412530",
    fiscal_address: "Av. de la Industria 14",
    postal_code: "28823",
    city: "Coslada",
    province: "Madrid",
    billing_email: "facturacion.norvia@example.com",
    version: 3,
  },
  transfer: null,
  members: [],
  warehouses: [],
  ...change,
});

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

const fetchMock = vi.fn<(url: string, init: RequestInit) => Promise<Response>>();

/* Lo que se pidió: método, ruta (sin el origen), cuerpo y Bearer. */
const requests = () =>
  fetchMock.mock.calls.map(([url, init]) => ({
    method: init.method,
    path: url.replace(/^.*\/api\/backoffice\//, ""),
    body: init.body ? JSON.parse(String(init.body)) : undefined,
    auth: (init.headers as Record<string, string>).Authorization,
  }));

const org = (id: string = ORG["ORG-0412"]) =>
  c.getSnapshot().organizations.find((o) => o.id === id)!;

/* Baja el uso de Norvia para que un plan menor lo cubra. */
const withLowUsage = () =>
  c.seed({
    organizations: c
      .getSnapshot()
      .organizations.map((o) => (o.id === ORG["ORG-0412"] ? { ...o, warehouses: 1, people: 1 } : o)),
  });

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
  c.seed(fixtureState());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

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
    ["adminEmail", { adminEmail: "" }],
    ["adminEmail", { adminEmail: "rosa" }],
  ] as [keyof NewOrganizationInput, Partial<NewOrganizationInput>][])(
    "rechaza %s inválido",
    (field, change) => {
      expect(Object.keys(check(change))).toEqual([field]);
    },
  );

  it("el error lleva el primer campo afectado", () => {
    const error = new OrganizationFieldError({ cif: "x", adminEmail: "y" });
    expect(error.field).toBe("cif");
  });
});

describe("validación de cambios de plan y gestor", () => {
  const plans = catalog.plans.map((p) => ({ ...p }));
  const usage = { plan: "Profesional" as const, warehouses: 4, people: 9, ownerId: "ana" };

  it("explica por qué un plan no cubre el uso", () => {
    expect(planShortfall(usage, plans[1])).toBe("Usan 4 almacenes y este plan permite 3");
    expect(planShortfall(usage, plans[0])).toBe(
      "Usan 4 almacenes y este plan permite 1. Usan 9 personas y este plan permite 5",
    );
    expect(planShortfall(usage, plans[2])).toBe("");
  });

  it("exige motivo y un plan distinto que cubra el uso", () => {
    expect(validatePlanChange(usage, "Empresa", " ", { plans })).toEqual({
      reason: "Indica el motivo. Queda en Auditoría.",
    });
    expect(validatePlanChange(usage, "Empresa", "Crece", { plans })).toEqual({});
    expect(Object.keys(validatePlanChange(usage, "Profesional", "x", { plans }))).toEqual(["plan"]);
    expect(Object.keys(validatePlanChange(usage, "Oro", "x", { plans }))).toEqual(["plan"]);
  });

  it("el gestor debe ser otro de la lista", () => {
    const managers = ["ana", "oscar"];
    expect(validateOwnerChange(usage, "oscar", managers)).toEqual({});
    expect(Object.keys(validateOwnerChange(usage, "", managers))).toEqual(["owner"]);
    expect(Object.keys(validateOwnerChange(usage, "ana", managers))).toEqual(["owner"]);
    expect(Object.keys(validateOwnerChange(usage, "nadie", managers))).toEqual(["owner"]);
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
});

describe("alta de organización", () => {
  it("envía el alta con el formato de la API y deja la organización en la lista y en los totales", async () => {
    const created = detail({
      uuid: "11111111-1111-4111-8111-111111111111",
      code: "ORG-0750",
      name: "Aceites del Sur",
      plan: "PROFESSIONAL",
      status: "TRIAL",
      trial_ends_on: "2026-11-09",
      account_manager: { uuid: OSCAR, name: "Óscar Pita", email: "oscar.pita@example.com" },
    });
    fetchMock.mockResolvedValue(json(created, 201));
    const before = c.getSnapshot().organizationTotals;

    const record = await c.createOrganization(valid);

    expect(requests()).toEqual([
      {
        method: "POST",
        path: "organizations",
        auth: "Bearer token-de-prueba",
        body: {
          name: "Aceites del Sur",
          cif: "B12345678",
          province: "Jaén",
          plan: "PROFESSIONAL",
          start: "TRIAL",
          account_manager: OSCAR,
          admin_email: "rosa@aceites.example",
        },
      },
    ]);
    expect(record).toMatchObject({ code: "ORG-0750", status: "En prueba", ownerId: OSCAR });
    const s = c.getSnapshot();
    expect(s.organizations[0].id).toBe(record.id);
    expect(s.organizationTotals.Todas).toBe(before.Todas + 1);
    expect(s.organizationTotals["En prueba"]).toBe(before["En prueba"] + 1);
    expect(globalSearch("aceites", s)[0].to).toBe(`/organizations/${record.id}`);
  });

  it("rechaza un formulario inválido y un CIF repetido sin llamar a la API", async () => {
    await expect(c.createOrganization({ ...valid, name: "" })).rejects.toBeInstanceOf(
      OrganizationFieldError,
    );
    await expect(c.createOrganization({ ...valid, cif: "b86 412530" })).rejects.toMatchObject({
      field: "cif",
      errors: { cif: "Ya existe una organización con este CIF." },
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("un error de campo del servidor llega al campo del formulario", async () => {
    fetchMock.mockResolvedValue(
      json({ account_manager: ["Invalid pk"], admin_email: ["Enter a valid email address."] }, 400),
    );
    await expect(c.createOrganization(valid)).rejects.toMatchObject({
      name: "OrganizationFieldError",
      field: "owner",
      errors: { owner: "Invalid pk", adminEmail: "Enter a valid email address." },
    });
    expect(c.getSnapshot().organizations.some((o) => o.name === "Aceites del Sur")).toBe(false);
  });

  it("un 403 no se convierte en error de campo", async () => {
    fetchMock.mockResolvedValue(json({ detail: "Usted no tiene permiso para realizar esta acción." }, 403));
    const error = await c.createOrganization(valid).catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      status: 403,
      message: "Usted no tiene permiso para realizar esta acción.",
    });
  });
});

describe("cambios de plan y gestor", () => {
  it("cambia el plan con el código de la API y aplica la ficha que devuelve", async () => {
    withLowUsage();
    fetchMock.mockResolvedValue(
      json(
        detail({
          plan: "PROFESSIONAL",
          usage: { warehouses: 1, max_warehouses: 3, people: 1, max_people: 10 },
        }),
      ),
    );

    const changed = await c.changeOrganizationPlan(ORG["ORG-0412"], "Profesional", " Baja de uso ");

    expect(requests()).toEqual([
      {
        method: "POST",
        path: `organizations/${ORG["ORG-0412"]}/plan`,
        auth: "Bearer token-de-prueba",
        body: { plan: "PROFESSIONAL", reason: "Baja de uso" },
      },
    ]);
    expect(changed).toMatchObject({ plan: "Profesional", maxWh: 3, maxPeople: 10 });
    expect(org().plan).toBe("Profesional");
  });

  it("tras un cambio auditado caducan Inicio, Auditoría y la ficha", async () => {
    withLowUsage();
    fetchMock.mockResolvedValue(json(detail({ plan: "PROFESSIONAL" })));
    await c.changeOrganizationPlan(ORG["ORG-0412"], "Profesional", "Motivo");
    const { status } = c.getSnapshot();
    expect(status.teamActions.stale).toBe(true);
    expect(status["audit:7"].stale).toBe(true);
    expect(status[`org:${ORG["ORG-0412"]}`].stale).toBe(true);
    expect(status.invoices.stale).toBe(false);
  });

  it("rechaza en el cliente un plan que no cubre el uso y un motivo vacío, sin llamar a la API", async () => {
    await expect(c.changeOrganizationPlan(ORG["ORG-0412"], "Básico", "x")).rejects.toMatchObject({
      field: "plan",
    });
    withLowUsage();
    await expect(
      c.changeOrganizationPlan(ORG["ORG-0412"], "Profesional", " "),
    ).rejects.toBeInstanceOf(ChangeFieldError);
    await expect(c.changeOrganizationPlan("no-existe", "Básico", "x")).rejects.toThrow("No existe");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("un 400 con el motivo vuelve como error de su campo", async () => {
    withLowUsage();
    fetchMock.mockResolvedValue(json({ reason: ["Este campo no puede estar en blanco."] }, 400));
    await expect(
      c.changeOrganizationPlan(ORG["ORG-0412"], "Profesional", "x"),
    ).rejects.toMatchObject({ name: "ChangeFieldError", field: "reason" });
  });

  it("pide el traspaso con el uuid del gestor y el motivo opcional", async () => {
    fetchMock.mockResolvedValue(
      json(
        detail({
          transfer: {
            to: { uuid: OSCAR, name: "Óscar Pita", email: "oscar.pita@example.com" },
            requested_by: { uuid: "x", name: "Irene Campos", email: "irene@example.com" },
            reason: "",
            requested_at: "2026-10-26T09:00:00Z",
            deadline: "2026-11-02T09:00:00Z",
          },
        }),
      ),
    );
    const changed = await c.requestOwnerTransfer(ORG["ORG-0412"], OSCAR, "");
    expect(requests()[0]).toMatchObject({
      method: "POST",
      path: `organizations/${ORG["ORG-0412"]}/owner-transfer`,
      body: { account_manager: OSCAR, reason: "" },
    });
    expect(changed.transfer).toMatchObject({ to: "Óscar Pita", requestedBy: "Irene Campos" });
    expect(changed.owner).toBe("Sara Llorente");
  });

  it("no pide un traspaso al gestor actual y avisa si ya hay uno pendiente", async () => {
    await expect(c.requestOwnerTransfer(ORG["ORG-0412"], SARA, "")).rejects.toMatchObject({
      field: "owner",
    });
    expect(fetchMock).not.toHaveBeenCalled();
    fetchMock.mockResolvedValue(json({ detail: "Ya hay un traspaso pendiente." }, 409));
    await expect(c.requestOwnerTransfer(ORG["ORG-0412"], OSCAR, "")).rejects.toMatchObject({
      status: 409,
      message: "Ya hay un traspaso pendiente.",
    });
  });

  it("cancela el traspaso con DELETE", async () => {
    fetchMock.mockResolvedValue(json(detail()));
    const changed = await c.cancelOwnerTransfer(ORG["ORG-0412"]);
    expect(requests()[0]).toMatchObject({
      method: "DELETE",
      path: `organizations/${ORG["ORG-0412"]}/owner-transfer`,
    });
    expect(changed.transfer).toBeUndefined();
    fetchMock.mockResolvedValue(json({ detail: "No hay ningún traspaso pendiente." }, 409));
    await expect(c.cancelOwnerTransfer(ORG["ORG-0412"])).rejects.toMatchObject({
      message: "No hay ningún traspaso pendiente.",
    });
  });
});

describe("suspender, exportar y notas", () => {
  it("suspende con el motivo y ajusta los totales", async () => {
    fetchMock.mockResolvedValue(json(detail({ status: "SUSPENDED" })));
    const before = c.getSnapshot().organizationTotals;
    const changed = await c.suspendOrganization(ORG["ORG-0412"], "  Impago  ");
    expect(requests()[0]).toMatchObject({
      method: "POST",
      path: `organizations/${ORG["ORG-0412"]}/suspend`,
      body: { reason: "Impago" },
    });
    expect(changed.status).toBe("Suspendida");
    const after = c.getSnapshot().organizationTotals;
    expect(after.Suspendida).toBe(before.Suspendida + 1);
    expect(after.Activa).toBe(before.Activa - 1);
  });

  it("rechaza sin motivo, ya suspendida o de baja, sin llamar a la API", async () => {
    await expect(c.suspendOrganization(ORG["ORG-0412"], " ")).rejects.toBeInstanceOf(
      ChangeFieldError,
    );
    await expect(c.suspendOrganization(ORG["ORG-0219"], "x")).rejects.toThrow("ya está suspendida");
    await expect(c.suspendOrganization(ORG["ORG-0184"], "x")).rejects.toThrow("de baja");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("exporta con POST y devuelve el fichero con su nombre", async () => {
    fetchMock.mockResolvedValue(
      new Response('[{"model":"organizations.organization"}]', { status: 200 }),
    );
    const { blob, filename } = await c.requestOrganizationExport(ORG["ORG-0412"]);
    expect(requests()[0]).toMatchObject({
      method: "POST",
      path: `organizations/${ORG["ORG-0412"]}/export`,
    });
    expect(filename).toMatch(/^ORG-0412-\d{8}\.json$/);
    expect(await blob.text()).toContain("organizations.organization");
  });

  it("añade la nota con la respuesta del servidor y rechaza una vacía", async () => {
    fetchMock.mockResolvedValue(
      json(
        {
          uuid: "n1",
          author: { name: "Irene Campos" },
          text: "Llamar el lunes",
          created_at: "2026-10-26T10:00:00Z",
        },
        201,
      ),
    );
    await c.addOrganizationNote(ORG["ORG-0412"], "  Llamar el lunes ");
    expect(requests()[0]).toMatchObject({
      method: "POST",
      path: `organizations/${ORG["ORG-0412"]}/notes`,
      body: { text: "Llamar el lunes" },
    });
    expect(c.getSnapshot().orgNotesById[ORG["ORG-0412"]].at(-1)).toEqual({
      author: "Irene Campos",
      date: "26 oct",
      text: "Llamar el lunes",
    });
    await expect(c.addOrganizationNote(ORG["ORG-0412"], " ")).rejects.toThrow("Escribe el contenido");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("el reintento de una factura da el aviso de que no hay pasarela", async () => {
    fetchMock.mockResolvedValue(
      json({ detail: "Todavía no hay integración de pagos: no se ha cobrado nada." }, 501),
    );
    const invoice = c.getSnapshot().invoices[0];
    await expect(c.retryInvoice(invoice.id)).rejects.toMatchObject({
      status: 501,
      message: "No se ha cobrado nada: todavía no hay pasarela de pagos.",
    });
    expect(requests()[0].path).toBe(`invoices/${invoice.id}/retry`);
  });
});

describe("datos de facturación", () => {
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
  const conflict = () =>
    json({ detail: "Otra persona ha cambiado estos datos mientras tanto. Recárgalos y vuelve a intentarlo." }, 409);

  it("las semillas traen datos completos y coherentes", () => {
    const { organizations, organizationCatalog } = c.getSnapshot();
    expect(organizations).toHaveLength(14);
    for (const o of organizations) {
      const b = o.billingDetails;
      expect(Object.keys(b).sort()).toEqual([...BILLING_FIELDS].sort());
      expect(isBillingComplete(b), o.id).toBe(true);
      expect(validateBillingDetails(b, organizationCatalog), o.id).toEqual({});
      expect(b.cif).toBe(o.cif);
      expect(b.province).toBe(o.province);
    }
    expect(billingAddress(org().billingDetails)).toBe(
      "Av. de la Industria 14, 28823 Coslada (Madrid)",
    );
  });

  it("valida cada campo obligatorio, el CIF, el correo, el código postal y la provincia", () => {
    const cat = { provinces: ["Valencia"] };
    const empty = Object.fromEntries(BILLING_FIELDS.map((k) => [k, " "])) as typeof details;
    expect(Object.keys(validateBillingDetails(empty, cat))).toEqual(BILLING_FIELDS);
    expect(validateBillingDetails(details, cat)).toEqual({});
    expect(validateBillingDetails({ ...details, cif: "1234" }, cat).cif).toBeDefined();
    expect(validateBillingDetails({ ...details, email: "a@b" }, cat).email).toBeDefined();
    expect(validateBillingDetails({ ...details, postalCode: "4698" }, cat).postalCode).toBeDefined();
    expect(validateBillingDetails({ ...details, province: "Oz" }, cat).province).toBeDefined();
    expect(new BillingFieldError({ city: "x", cif: "y" }).field).toBe("cif");
  });

  it("guarda con PUT, normalizado y con la versión que se leyó", async () => {
    fetchMock.mockResolvedValue(json(detail()));
    await c.updateBillingDetails(ORG["ORG-0377"], details);
    expect(requests()[0]).toMatchObject({
      method: "PUT",
      path: `organizations/${ORG["ORG-0377"]}/billing-details`,
      body: {
        legal_name: "Agroval Cooperativa, S. Coop. V.",
        tax_id: "F46127890",
        fiscal_address: "Camino Viejo 2",
        postal_code: "46980",
        city: "Paterna",
        province: "Valencia",
        billing_email: "pagos@example.com",
        payment_method: "Tarjeta acabada en 4242",
        version: 1,
      },
    });
  });

  it("guardar lo mismo no llama a la API", async () => {
    const same = { ...org().billingDetails };
    expect(await c.updateBillingDetails(ORG["ORG-0412"], same)).toBe(org());
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("rechaza datos inválidos sin llamar a la API", async () => {
    await expect(
      c.updateBillingDetails(ORG["ORG-0412"], { ...details, cif: "" }),
    ).rejects.toBeInstanceOf(BillingFieldError);
    await expect(c.updateBillingDetails("no-existe", details)).rejects.toThrow("No existe");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("un error de campo del servidor llega al campo del formulario", async () => {
    fetchMock.mockResolvedValue(
      json({ tax_id: ["Ya existe una organización con este CIF."] }, 400),
    );
    await expect(c.updateBillingDetails(ORG["ORG-0377"], details)).rejects.toMatchObject({
      name: "BillingFieldError",
      field: "cif",
      errors: { cif: "Ya existe una organización con este CIF." },
    });
  });

  it("un 409 de versión avisa y marca la ficha para recargar", async () => {
    fetchMock.mockResolvedValue(conflict());
    await expect(
      c.updateBillingDetails(ORG["ORG-0412"], { ...org().billingDetails, city: "Otra" }),
    ).rejects.toMatchObject({
      status: 409,
      message: "Otra persona ha cambiado estos datos mientras tanto. Recárgalos y vuelve a intentarlo.",
    });
    expect(c.getSnapshot().status[`org:${ORG["ORG-0412"]}`].stale).toBe(true);
  });

  it("repite una vez el 409 de interbloqueo y el segundo intento vale", async () => {
    fetchMock
      .mockResolvedValueOnce(
        json({ detail: "La operación ha chocado con otra; vuelve a intentarla." }, 409),
      )
      .mockResolvedValueOnce(json(detail({ status: "SUSPENDED" })));
    await c.suspendOrganization(ORG["ORG-0412"], "Impago");
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(org().status).toBe("Suspendida");
  });
});
