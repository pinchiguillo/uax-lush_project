import type { LegalFieldSpec, PlanSummary } from "../../types";

export const initialPeople = [
  {
    name: "Lucía Martín",
    job: "Administradora",
    role: "Administración",
    wh: [
      "Administración",
      "Administración",
      "Administración",
      "Administración",
    ],
    last: "Ahora",
  },
  {
    name: "Jorge Ruiz",
    job: "Responsable de almacén",
    role: "Responsable",
    wh: ["Solo consulta", "Responsable", "Solo consulta", "Sin acceso"],
    last: "Hace 3 h",
  },
  {
    name: "Marta Castro",
    job: "Responsable de almacén",
    role: "Responsable",
    wh: ["Solo consulta", "Sin acceso", "Responsable", "Sin acceso"],
    last: "Hace 1 h",
  },
  {
    name: "Ana Soler",
    job: "Operaria",
    role: "Operario",
    wh: ["Operario", "Sin acceso", "Sin acceso", "Sin acceso"],
    last: "Hace 26 min",
  },
  {
    name: "Pablo Gil",
    job: "Operario",
    role: "Operario",
    wh: ["Operario", "Solo consulta", "Sin acceso", "Sin acceso"],
    last: "Hace 2 h",
  },
  {
    name: "Diego Vidal",
    job: "Solo consulta",
    role: "Solo consulta",
    wh: ["Solo consulta", "Solo consulta", "Solo consulta", "Solo consulta"],
    last: "Ayer",
  },
];

export const roleDescriptions: [string, string][] = [
  [
    "Administración",
    "Todo, en todos los almacenes, incluida la configuración, las personas y la facturación.",
  ],
  [
    "Responsable",
    "Opera el almacén, aprueba ajustes y recuentos, crea traspasos y edita la distribución.",
  ],
  [
    "Operario",
    "Recibe, ubica, reubica, prepara y expide. Propone ajustes, que aprueba un responsable.",
  ],
  [
    "Solo consulta",
    "Ve stock, mapa, movimientos e informes. No puede cambiar nada.",
  ],
];

export const initialPlanSummary: PlanSummary = {
  name: "Plan Empresa",
  description: "Hasta 10 almacenes y 50 personas · Renovación mensual",
  status: "Al corriente de pago",
  maxWarehouses: 10,
  maxPeople: 50,
  activePeopleCount: 18,
};

/**
 * Requisitos legales y fiscales (#46): definición de campos obligatorios
 * de facturación / AEAT y reglas de validación para personas jurídicas y entidades.
 */
export const legalRequirementsSpec = {
  reference: "Subtarea #46 · Requisitos legales y fiscales (AEAT / RD 1619/2012)",
  taxIdRegex: /^[A-HJ-NP-SUVW]\d{7}[0-9A-J]$/i,
  postalCodeInAddressRegex: /\b\d{5}\b/,
  fields: [
    {
      key: "name",
      label: "Nombre comercial",
      placeholder: "Norvia Distribución",
      helperText: "Nombre identificativo en albaranes y etiquetas logísticas.",
    },
    {
      key: "legalName",
      label: "Razón social",
      placeholder: "Norvia Distribución, S.L.",
      helperText:
        "Denominación social inscrita en el Registro Mercantil (#46).",
    },
    {
      key: "taxId",
      label: "CIF / NIF de la entidad",
      placeholder: "B86412530",
      helperText:
        "Letra de tipo societario + 7 dígitos + dígito/letra de control (#46).",
      pattern: "^[A-HJ-NP-SUVW]\\d{7}[0-9A-J]$",
    },
    {
      key: "address",
      label: "Dirección fiscal",
      placeholder: "Av. de la Industria 14, 28823 Coslada (Madrid)",
      helperText:
        "Domicilio fiscal completo incluyendo código postal de 5 dígitos (#46).",
    },
  ] satisfies LegalFieldSpec[],
};

export function validateLegalFiscalData(input: {
  name: string;
  legalName: string;
  taxId: string;
  address: string;
}): string | null {
  if (!input.name.trim()) return "El nombre comercial es obligatorio (#46).";
  if (input.legalName.trim().length < 4)
    return "La razón social debe incluir la denominación mercantil completa (#46).";
  if (!legalRequirementsSpec.taxIdRegex.test(input.taxId.trim()))
    return "El CIF no cumple el formato legal español (p. ej. B86412530) (#46).";
  if (
    input.address.trim().length < 8 ||
    !legalRequirementsSpec.postalCodeInAddressRegex.test(input.address)
  )
    return "La dirección fiscal debe incluir vía, municipio y código postal de 5 dígitos (#46).";
  return null;
}

export const roleLevels = [
  "Sin acceso",
  "Solo consulta",
  "Operario",
  "Responsable",
  "Administración",
];

export const rolePolicy = { noAccess: "Sin acceso", administrator: "Administración", manager: "Responsable" };
