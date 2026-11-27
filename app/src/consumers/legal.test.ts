import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionConsumer } from "./sessions";
import { warehouseConsumer } from "./warehouse";
import { LegalValidationError, normalizeTaxId, restoreGeneralSettings, taxIdError, validateFiscalIdentity, validateGeneralSettings } from "./legal";
import type { EditableGeneralSettings } from "./legal";

const initial = structuredClone(warehouseConsumer.getSnapshot());
const initialSession = structuredClone(sessionConsumer.getSnapshot());
const editable = (): EditableGeneralSettings => {
  const { name, fiscalAddress, billingEmail, billingContactName, privacyContactEmail, cutoff, picking } = structuredClone(initial.settings);
  return { name, fiscalAddress, billingEmail, billingContactName, privacyContactEmail, cutoff, picking };
};
const save = (settings = editable(), expectedVersion = warehouseConsumer.getSnapshot().legalProfile.version, organizationId = initial.legalProfile.organizationId) => warehouseConsumer.saveGeneralSettings({ settings, expectedVersion, organizationId });
afterEach(async () => {
  vi.restoreAllMocks(); vi.unstubAllGlobals();
  await warehouseConsumer.mutate((draft) => Object.assign(draft, structuredClone(initial)));
});

describe("NIF de entidades", () => {
  it.each(["B12345674", "P1234567D", "G12345674", "B00000000", "P0000000J", "B86412533", " b-12345674 "])("acepta el control de %s sin afirmar verificación censal", (value) => expect(taxIdError(value)).toBeNull());
  it.each(["B12345675", "B1234567D", "P12345674", "G1234567D", "B86412530", "K1234567L", "12345678Z", "X1234567L", "I1234567D", "B1234567", "B123456745", "B12.345674", "ESB12345674", "Ｂ12345674", "", "B1234567\u017f"])("rechaza %s", (value) => expect(taxIdError(value)).not.toBeNull());
  it("normaliza solo separadores permitidos y admite denominaciones cortas", () => {
    expect(normalizeTaxId(" b-12345674 ")).toBe("B12345674");
    expect(validateFiscalIdentity({ legalName: " Ñ ", taxId: "b-12345674" })).toEqual({ legalName: "Ñ", taxId: "B12345674" });
    expect(() => validateFiscalIdentity({ legalName: "Empresa\n", taxId: "B12345674" })).toThrow(LegalValidationError);
  });
});

describe("domicilio y contactos", () => {
  it("preserva ceros iniciales y admite s/n y complemento vacío", () => {
    const input = editable();
    input.fiscalAddress = { ...input.fiscalAddress, line1: "Paraje s/n", postalCode: "01001", provinceCode: "01", city: "Vitoria-Gasteiz" };
    expect(validateGeneralSettings(input, [input.picking]).fiscalAddress).toEqual(input.fiscalAddress);
  });
  it.each([
    { postalCode: "00001" }, { postalCode: "53001" }, { postalCode: "1001" },
    { provinceCode: "08" }, { countryCode: "FR" }, { city: " " }, { line1: " " },
  ])("rechaza un domicilio incompleto o inconsistente: %j", (patch) => {
    const input = editable(); Object.assign(input.fiscalAddress, patch);
    expect(() => validateGeneralSettings(input, [input.picking])).toThrow(LegalValidationError);
  });
  it("devuelve errores por campo y no acepta horas ni criterios inventados", () => {
    const input = { ...editable(), billingEmail: "sin-correo", privacyContactEmail: "", cutoff: "25:60", picking: "inventado" };
    try { validateGeneralSettings(input, [initial.settings.picking]); expect.fail("Debe rechazar"); }
    catch (error) { expect((error as LegalValidationError).fields).toMatchObject({ billingEmail: expect.any(String), privacyContactEmail: expect.any(String), cutoff: expect.any(String), picking: expect.any(String) }); }
  });
  it("migra una dirección libre sin inventar su desglose ni corregir el NIF", () => {
    const result = restoreGeneralSettings(initial.settings, { name: "Anterior", legalName: "Anterior SL", taxId: "B86412530", address: "Dirección antigua 28001", occupancyWarningPct: 77 });
    expect(result.taxId).toBe("B86412530");
    expect(result.fiscalAddress.city).toBe(""); expect(result.fiscalAddress.postalCode).toBe("");
    expect(result.billingEmail).toBe(""); expect(result).not.toHaveProperty("address");
    expect(result.occupancyWarningPct).toBe(77);
    expect(result.mapLegendRanges).toEqual(initial.settings.mapLegendRanges);
  });
});

describe("mutaciones de General", () => {
  it("versiona cambios y preserva la identidad, el destino vigente y el historial", async () => {
    const input = editable(); input.fiscalAddress.line1 = "Calle Nueva s/n"; input.billingEmail = "nuevo@example.com";
    await save(input);
    const after = warehouseConsumer.getSnapshot();
    expect(after.settings.fiscalAddress.line1).toBe("Calle Nueva s/n");
    expect(after.settings.taxId).toBe(initial.settings.taxId);
    expect(after.settings.billingEmail).toBe(initial.settings.billingEmail);
    expect(after.legalProfile.pendingBillingEmail).toBe("nuevo@example.com");
    expect(after.legalProfile.history[0].previousSettings).toEqual(initial.settings);
    expect(initial.settings.fiscalAddress.line1).not.toBe("Calle Nueva s/n");
    expect(after.legalProfile.verification).toBe("pending");
    await expect(save(input, initial.legalProfile.version)).rejects.toThrow("han cambiado");
    expect(warehouseConsumer.getSnapshot()).toBe(after);
  });
  it.each(["taxId", "legalName", "fefo", "verification", "version"])("rechaza asignación masiva de %s", async (key) => {
    const before = warehouseConsumer.getSnapshot();
    await expect(save({ ...editable(), [key]: "manipulado" })).rejects.toThrow("backoffice");
    expect(warehouseConsumer.getSnapshot()).toBe(before);
  });
  it("rechaza otro tenant y una sesión no autorizada o de soporte", async () => {
    await expect(save(editable(), initial.legalProfile.version, "otra")).rejects.toThrow("permiso");
    for (const patch of [
      { activeOrgId: "agroval" },
      { organizationPermissions: { norvia: { manageGeneralSettings: false, readOnlySupport: false } } },
      { organizationPermissions: { norvia: { manageGeneralSettings: true, readOnlySupport: true } } },
    ]) {
      vi.spyOn(sessionConsumer, "getSnapshot").mockReturnValue({ ...initialSession, ...patch });
      await expect(save()).rejects.toThrow("permiso");
      vi.restoreAllMocks();
    }
  });
  it("registra una propuesta normalizada sin cambiar identidad y evita duplicados", async () => {
    const request = { organizationId: initial.legalProfile.organizationId, expectedVersion: initial.legalProfile.version, kind: "identity" as const, reason: "Cambio de denominación", proposedIdentity: { legalName: "Nueva SL", taxId: "b-12345674" } };
    await warehouseConsumer.requestLegalChange(request);
    const after = warehouseConsumer.getSnapshot();
    expect(after.settings).toEqual(initial.settings);
    expect(after.legalProfile.requests[0]).toMatchObject({ status: "pending", proposedIdentity: { taxId: "B12345674" } });
    await expect(warehouseConsumer.requestLegalChange({ ...request, expectedVersion: after.legalProfile.version })).rejects.toThrow("Ya existe");
  });
  it("no registra una propuesta con control erróneo y permite revisión de tipos no soportados sin falsear NIF", async () => {
    const request = { organizationId: initial.legalProfile.organizationId, expectedVersion: initial.legalProfile.version, kind: "identity" as const, reason: "Revisar tipo de titular" };
    await expect(warehouseConsumer.requestLegalChange({ ...request, proposedIdentity: { legalName: "Otra", taxId: "B12345675" } })).rejects.toThrow(LegalValidationError);
    await warehouseConsumer.requestLegalChange(request);
    expect(warehouseConsumer.getSnapshot().legalProfile.requests[0].proposedIdentity).toBeUndefined();
  });
  it("un fallo de persistencia no publica datos ni auditoría", async () => {
    const before = warehouseConsumer.getSnapshot();
    vi.stubGlobal("localStorage", { setItem: () => { throw Error("Sin espacio"); } });
    await expect(save({ ...editable(), name: "Cambio" })).rejects.toThrow("Sin espacio");
    expect(warehouseConsumer.getSnapshot()).toBe(before);
  });
});

describe("cierre de sesión", () => {
  it("borra la sesión guardada y va al logout de auth", () => {
    const assign = vi.fn();
    const removeItem = vi.fn();
    vi.stubGlobal("location", { assign, origin: "http://localhost:5190" });
    vi.stubGlobal("localStorage", { removeItem });
    sessionConsumer.logout();
    expect(removeItem).toHaveBeenCalledWith("estiba-session-v1");
    expect(assign).toHaveBeenCalledWith(expect.stringContaining("/logout"));
    vi.unstubAllGlobals();
  });
});
