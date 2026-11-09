import { normalizeSearch } from "./filters";
import type {
  BillingDetails,
  BillingField,
  ChangeField,
  NewOrganizationField,
  NewOrganizationInput,
  OrganizationCatalog,
  OrganizationRecord,
  PlanOption,
} from "../types";

export type OrganizationErrors = Partial<Record<NewOrganizationField, string>>;

export const FIELD_ORDER: NewOrganizationField[] = [
  "name",
  "cif",
  "province",
  "plan",
  "start",
  "owner",
  "adminName",
  "adminEmail",
];

export class OrganizationFieldError extends Error {
  readonly field: NewOrganizationField;
  readonly errors: OrganizationErrors;

  constructor(errors: OrganizationErrors) {
    const field = FIELD_ORDER.find((key) => errors[key]);
    if (!field) throw Error("Faltan los errores del formulario.");
    super(errors[field]);
    this.name = "OrganizationFieldError";
    this.field = field;
    this.errors = errors;
  }
}

export const normalizeCif = (value: string) =>
  value.replace(/\s+/g, "").toUpperCase();

export const isCif = (value: string) => /^[A-Z]\d{7}[A-Z0-9]$/.test(value);

export const isEmail = (value: string) =>
  /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);

export const duplicateCifMessage = "Ya existe una organización con este CIF.";

export function validateOrganization(
  input: NewOrganizationInput,
  catalog: Pick<OrganizationCatalog, "plans" | "provinces">,
  managers: string[] = [],
): OrganizationErrors {
  const errors: OrganizationErrors = {};
  const cif = normalizeCif(input.cif);
  const email = input.adminEmail.trim();

  if (!input.name.trim()) errors.name = "Escribe el nombre de la organización.";
  if (!cif) errors.cif = "Escribe el CIF.";
  else if (!isCif(cif))
    errors.cif = "Usa una letra, 7 números y un dígito o letra de control.";
  if (!input.province.trim()) errors.province = "Elige la provincia.";
  else if (!catalog.provinces.includes(input.province))
    errors.province = "Elige una provincia de la lista.";
  if (!catalog.plans.some((p) => p.name === input.plan))
    errors.plan = "Elige un plan.";
  if (input.start !== "En prueba" && input.start !== "Activa")
    errors.start = "Elige cómo empieza.";
  if (!input.owner) errors.owner = "Elige el gestor de la cuenta.";
  else if (!managers.includes(input.owner))
    errors.owner = "Elige un gestor de la lista.";
  if (!input.adminName.trim())
    errors.adminName = "Escribe su nombre.";
  if (!email) errors.adminEmail = "Escribe su correo.";
  else if (!isEmail(email)) errors.adminEmail = "Escribe un correo válido.";
  return errors;
}

export const nextOrganizationCode = (codes: string[]) => {
  const highest = codes.reduce((max, code) => {
    const n = /^ORG-(\d+)$/.exec(code);
    return n ? Math.max(max, Number(n[1])) : max;
  }, 0);
  return `ORG-${String(highest + 1).padStart(4, "0")}`;
};

export type ChangeErrors = Partial<Record<ChangeField, string>>;

export class ChangeFieldError extends Error {
  readonly field: ChangeField;
  readonly errors: ChangeErrors;

  constructor(errors: ChangeErrors) {
    const field = (["plan", "owner", "reason"] as const).find((key) => errors[key]);
    if (!field) throw Error("Faltan los errores del formulario.");
    super(errors[field]);
    this.name = "ChangeFieldError";
    this.field = field;
    this.errors = errors;
  }
}

type Usage = Pick<OrganizationRecord, "warehouses" | "people">;

export function planShortfall(usage: Usage, plan: PlanOption) {
  const parts: string[] = [];
  if (usage.warehouses > plan.warehouses)
    parts.push(
      `Usan ${usage.warehouses} almacenes y este plan permite ${plan.warehouses}`,
    );
  if (usage.people > plan.people)
    parts.push(
      `Usan ${usage.people} personas y este plan permite ${plan.people}`,
    );
  return parts.join(". ");
}

export const reasonRequiredMessage =
  "Indica el motivo. Queda en Auditoría.";

export function validatePlanChange(
  org: Usage & Pick<OrganizationRecord, "plan">,
  plan: string,
  reason: string,
  catalog: Pick<OrganizationCatalog, "plans">,
): ChangeErrors {
  const errors: ChangeErrors = {};
  const option = catalog.plans.find((p) => p.name === plan);
  if (!option) errors.plan = "Elige un plan.";
  else if (option.name === org.plan)
    errors.plan = "Elige un plan distinto del actual.";
  else {
    const shortfall = planShortfall(org, option);
    if (shortfall) errors.plan = `${shortfall}.`;
  }
  if (!reason.trim()) errors.reason = reasonRequiredMessage;
  return errors;
}

export function validateOwnerChange(
  org: Pick<OrganizationRecord, "owner">,
  owner: string,
  managers: string[],
): ChangeErrors {
  const errors: ChangeErrors = {};
  if (!owner) errors.owner = "Elige el gestor de la cuenta.";
  else if (!managers.includes(owner))
    errors.owner = "Elige un gestor de la lista.";
  else if (owner === org.owner)
    errors.owner = "Elige un gestor distinto del actual.";
  return errors;
}

export const suspendBlockedMessage = (status: OrganizationRecord["status"]) =>
  status === "Suspendida"
    ? "Esta organización ya está suspendida."
    : status === "Baja"
      ? "Esta organización está de baja."
      : "";

const fold = (value: string) =>
  normalizeSearch(value).replace(/\s+/g, " ").trim();

export const matchesOrganizationName = (typed: string, name: string) =>
  fold(typed) !== "" && fold(typed) === fold(name);

export function validateSuspension(reason: string): ChangeErrors {
  const errors: ChangeErrors = {};
  if (!reason.trim()) errors.reason = reasonRequiredMessage;
  return errors;
}

const months = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

export const dayLabelAfter = (today: string, days: number) => {
  const [day, month] = today.split(" ");
  const date = new Date(Date.UTC(2026, months.indexOf(month), Number(day) + days));
  return `${date.getUTCDate()} ${months[date.getUTCMonth()]}`;
};

export type BillingErrors = Partial<Record<BillingField, string>>;

export const BILLING_FIELDS: BillingField[] = [
  "legalName",
  "cif",
  "address",
  "postalCode",
  "city",
  "province",
  "email",
  "paymentMethod",
];

export class BillingFieldError extends Error {
  readonly field: BillingField;
  readonly errors: BillingErrors;

  constructor(errors: BillingErrors) {
    const field = BILLING_FIELDS.find((key) => errors[key]);
    if (!field) throw Error("Faltan los errores del formulario.");
    super(errors[field]);
    this.name = "BillingFieldError";
    this.field = field;
    this.errors = errors;
  }
}

export const cleanBillingDetails = (input: BillingDetails): BillingDetails => {
  const clean = (value: string) => value.trim().replace(/\s+/g, " ");
  return {
    legalName: clean(input.legalName),
    cif: normalizeCif(input.cif),
    address: clean(input.address),
    postalCode: input.postalCode.trim(),
    city: clean(input.city),
    province: input.province.trim(),
    email: input.email.trim().toLowerCase(),
    paymentMethod: clean(input.paymentMethod),
  };
};

export const startingBillingDetails = (
  name: string,
  cif: string,
  email: string,
): BillingDetails => ({
  legalName: name,
  cif,
  address: "",
  postalCode: "",
  city: "",
  province: "",
  email,
  paymentMethod: "",
});

export const billingAddress = (details: BillingDetails) => {
  const place = [details.postalCode, details.city].filter(Boolean).join(" ");
  const located =
    place && details.province && details.province !== details.city
      ? `${place} (${details.province})`
      : place || details.province;
  return [details.address, located].filter(Boolean).join(", ");
};

export const isBillingComplete = (details: BillingDetails) =>
  BILLING_FIELDS.every((key) => details[key].trim() !== "");

export function validateBillingDetails(
  input: BillingDetails,
  catalog: Pick<OrganizationCatalog, "provinces">,
): BillingErrors {
  const errors: BillingErrors = {};
  const details = cleanBillingDetails(input);

  if (!details.legalName) errors.legalName = "Escribe la razón social.";
  if (!details.cif) errors.cif = "Escribe el CIF.";
  else if (!isCif(details.cif))
    errors.cif = "Usa una letra, 7 números y un dígito o letra de control.";
  if (!details.address) errors.address = "Escribe la dirección fiscal.";
  if (!details.postalCode) errors.postalCode = "Escribe el código postal.";
  else if (!/^\d{5}$/.test(details.postalCode))
    errors.postalCode = "Usa 5 números.";
  if (!details.city) errors.city = "Escribe la ciudad.";
  if (!details.province) errors.province = "Elige la provincia.";
  else if (!catalog.provinces.includes(details.province))
    errors.province = "Elige una provincia de la lista.";
  if (!details.email) errors.email = "Escribe el correo de facturación.";
  else if (!isEmail(details.email))
    errors.email = "Escribe un correo válido.";
  if (!details.paymentMethod)
    errors.paymentMethod = "Escribe la forma de pago.";
  return errors;
}
