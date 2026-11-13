/** Product rules defined in docs/organization-legal-requirements.md (#46). */
export type FieldErrors = Record<string, string>;

export class LegalValidationError extends Error {
  readonly fields: FieldErrors;
  constructor(fields: FieldErrors) {
    super(Object.values(fields)[0]);
    this.fields = fields;
  }
}

export interface FiscalAddress {
  line1: string;
  line2: string;
  postalCode: string;
  city: string;
  provinceCode: string;
  countryCode: string;
}

export interface GeneralSettings {
  name: string;
  legalName: string;
  taxId: string;
  fiscalAddress: FiscalAddress;
  billingEmail: string;
  billingContactName: string;
  privacyContactEmail: string;
  cutoff: string;
  picking: string;
  fefo: boolean;
}

export type EditableGeneralSettings = Pick<GeneralSettings,
  "name" | "fiscalAddress" | "billingEmail" | "billingContactName" | "privacyContactEmail" | "cutoff" | "picking">;

export const normalizeTaxId = (value: string) => value.replace(/[ -]/g, "").replace(/[a-z]/g, (c) => c.toUpperCase());

export function taxIdError(value: string): string | null {
  const taxId = normalizeTaxId(value);
  if (!taxId) return "Indica el NIF de la entidad.";
  if (/^(?:[KLMXYZ]|[0-9])/.test(taxId))
    return "Este tipo de identificación requiere revisión; el alta automática admite NIF de entidades.";
  if (!/^[ABCDEFGHJNPQRSUVW][0-9]{7}[0-9A-J]$/.test(taxId))
    return "Indica un NIF de entidad de 9 caracteres, sin prefijo ES.";
  const digits = [...taxId.slice(1, 8)].map(Number);
  const sum = digits.reduce((total, digit, index) => {
    const doubled = digit * 2;
    return total + (index % 2 ? digit : Math.floor(doubled / 10) + doubled % 10);
  }, 0);
  const control = (10 - sum % 10) % 10;
  const expected = "NPQRSW".includes(taxId[0]) ? "JABCDEFGHI"[control] : String(control);
  return taxId[8] === expected ? null : "El carácter de control del NIF no es correcto para este tipo de entidad.";
}

function text(value: unknown, key: string, max: number, required: boolean, errors: FieldErrors) {
  if (typeof value !== "string") {
    errors[key] = "Indica un valor de texto.";
    return "";
  }
  const result = value.trim();
  if ([...value].some((character) => character.charCodeAt(0) < 32 || character.charCodeAt(0) === 127)) errors[key] = "No se admiten caracteres de control.";
  else if (required && !result) errors[key] = "Este campo es obligatorio.";
  else if (result.length > max) errors[key] = `No puede superar ${max} caracteres.`;
  return result;
}

function email(value: unknown, key: string, errors: FieldErrors) {
  const result = text(value, key, 254, true, errors);
  if (result && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(result)) errors[key] = "Indica un correo electrónico válido.";
  return result;
}

export function validateFiscalIdentity(input: { legalName: string; taxId: string }) {
  const errors: FieldErrors = {};
  const legalName = text(input.legalName, "legalName", 200, true, errors);
  const rawTaxId = text(input.taxId, "taxId", 40, true, errors);
  const problem = taxIdError(rawTaxId);
  if (problem) errors.taxId = problem;
  if (Object.keys(errors).length) throw new LegalValidationError(errors);
  return { legalName, taxId: normalizeTaxId(rawTaxId) };
}

export function validateGeneralSettings(input: EditableGeneralSettings, pickingMethods: readonly string[]) {
  const errors: FieldErrors = {};
  const allowed = ["name", "fiscalAddress", "billingEmail", "billingContactName", "privacyContactEmail", "cutoff", "picking"];
  if (Object.keys(input).some((key) => !allowed.includes(key)))
    throw Error("La identidad fiscal y los campos internos solo se modifican desde backoffice.");
  const address = input.fiscalAddress;
  if (!address || typeof address !== "object") throw new LegalValidationError({ "fiscalAddress.line1": "Completa el domicilio fiscal." });
  const addressKeys = ["line1", "line2", "postalCode", "city", "provinceCode", "countryCode"] as const;
  if (Object.keys(address).some((key) => !(addressKeys as readonly string[]).includes(key))) throw Error("El domicilio contiene campos no admitidos.");
  const fiscalAddress = Object.fromEntries(addressKeys.map((key) => [key,
    text(address[key], `fiscalAddress.${key}`, key.startsWith("line") ? 200 : key === "city" ? 100 : key === "postalCode" ? 5 : 2, key !== "line2", errors),
  ])) as unknown as FiscalAddress;
  if (!/^(0[1-9]|[1-4][0-9]|5[0-2])[0-9]{3}$/.test(fiscalAddress.postalCode)) errors["fiscalAddress.postalCode"] = "Indica un código postal español de cinco dígitos (provincia 01–52).";
  if (!/^(0[1-9]|[1-4][0-9]|5[0-2])$/.test(fiscalAddress.provinceCode) || !fiscalAddress.postalCode.startsWith(fiscalAddress.provinceCode)) errors["fiscalAddress.provinceCode"] = "La provincia debe coincidir con el código postal.";
  if (fiscalAddress.countryCode !== "ES") errors["fiscalAddress.countryCode"] = "Un cambio de país requiere revisión en backoffice.";
  const result: EditableGeneralSettings = {
    name: text(input.name, "name", 120, true, errors),
    fiscalAddress,
    billingEmail: email(input.billingEmail, "billingEmail", errors),
    billingContactName: text(input.billingContactName, "billingContactName", 120, false, errors),
    privacyContactEmail: email(input.privacyContactEmail, "privacyContactEmail", errors),
    cutoff: text(input.cutoff, "cutoff", 5, true, errors),
    picking: text(input.picking, "picking", 40, true, errors),
  };
  if (!/^([01][0-9]|2[0-3]):[0-5][0-9]$/.test(result.cutoff)) errors.cutoff = "Indica una hora válida (HH:MM).";
  if (!pickingMethods.includes(result.picking)) errors.picking = "Selecciona un criterio de salida disponible.";
  if (Object.keys(errors).length) throw new LegalValidationError(errors);
  return result;
}

export interface LegalChangeRequest {
  id: string;
  kind: "identity" | "privacy";
  status: "pending";
  organizationId: string;
  actor: string;
  createdAt: string;
  reason: string;
  proposedIdentity?: { legalName: string; taxId: string };
}

export interface LegalProfileState {
  organizationId: string;
  version: number;
  effectiveAt: string | null;
  verification: "pending" | "verified" | "rejected";
  pendingBillingEmail: string | null;
  legacyAddress: string | null;
  requests: LegalChangeRequest[];
  history: { version: number; actor: string; at: string; fields: string[]; previousSettings: GeneralSettings }[];
}

export function validateRequestReason(value: string) {
  const errors: FieldErrors = {};
  const reason = text(value, "reason", 1000, true, errors);
  if (Object.keys(errors).length) throw new LegalValidationError(errors);
  return reason;
}

/** Do not infer a structured address or certify old cached fiscal identities. */
export function restoreGeneralSettings<T extends GeneralSettings>(defaults: T, saved: Partial<T> & { address?: string } | undefined): T {
  if (!saved) return structuredClone(defaults);
  const savedSettings = { ...saved };
  delete savedSettings.address;
  const fiscalAddress = saved.fiscalAddress ?? { line1: "", line2: "", postalCode: "", city: "", provinceCode: "", countryCode: "ES" };
  return {
    ...defaults,
    ...savedSettings,
    name: saved.name ?? defaults.name,
    legalName: saved.legalName ?? "",
    taxId: saved.taxId ?? "",
    fiscalAddress: { ...fiscalAddress },
    billingEmail: saved.billingEmail ?? "",
    billingContactName: saved.billingContactName ?? "",
    privacyContactEmail: saved.privacyContactEmail ?? "",
    cutoff: saved.cutoff ?? defaults.cutoff,
    picking: saved.picking ?? defaults.picking,
    fefo: saved.fefo ?? (saved.picking ?? defaults.picking) === "FEFO",
  } as T;
}
