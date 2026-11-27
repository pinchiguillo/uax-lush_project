import { afterEach, describe, expect, it, vi } from "vitest";
import { sessionConsumer } from "./sessions";
import { warehouseConsumer } from "./warehouse";
import { LegalValidationError, normalizeTaxId, restoreGeneralSettings, taxIdError, validateFiscalIdentity, validateGeneralSettings } from "./legal";
import type { EditableGeneralSettings } from "./legal";

const initial = structuredClone(warehouseConsumer.getSnapshot());
const editable = (): EditableGeneralSettings => {
  const { name, fiscalAddress, billingEmail, billingContactName, privacyContactEmail, cutoff, picking } = structuredClone(initial.settings);
  return { name, fiscalAddress, billingEmail, billingContactName, privacyContactEmail, cutoff, picking };
};
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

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

describe("validación de General sin red", () => {
  it.each(["taxId", "legalName", "fefo", "verification", "version"])("rechaza asignación masiva de %s", (key) => {
    expect(() => validateGeneralSettings({ ...editable(), [key]: "manipulado" }, [initial.settings.picking])).toThrow("backoffice");
  });
});
