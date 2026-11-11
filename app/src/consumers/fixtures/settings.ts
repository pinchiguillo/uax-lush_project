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

/** Field metadata consumed by General. See docs/organization-legal-requirements.md. */
export const legalRequirementsSpec = {
  reference: "Datos fiscales",
  fields: [
    { key: "name", label: "Nombre comercial", helperText: "Nombre visible de la organización; no sustituye a la razón social.", required: true, maxLength: 120 },
    { key: "legalName", label: "Razón social", helperText: "La denominación completa se modifica mediante revisión en backoffice.", required: true, maxLength: 200, readOnly: true },
    { key: "taxId", label: "NIF de la entidad", helperText: "La comprobación del control no acredita la identidad censal.", required: true, maxLength: 40, readOnly: true },
    { key: "fiscalAddress.line1", label: "Vía y número", helperText: "Admite número, s/n, polígono o paraje.", required: true, maxLength: 200 },
    { key: "fiscalAddress.line2", label: "Complemento del domicilio", required: false, maxLength: 200 },
    { key: "fiscalAddress.postalCode", label: "Código postal", required: true, maxLength: 5 },
    { key: "fiscalAddress.city", label: "Municipio", required: true, maxLength: 100 },
    { key: "fiscalAddress.provinceCode", label: "Provincia", required: true, maxLength: 2 },
    { key: "fiscalAddress.countryCode", label: "País fiscal", helperText: "Un cambio de país requiere revisión en backoffice.", required: true, maxLength: 2, readOnly: true },
    { key: "billingEmail", label: "Correo de facturación", helperText: "Un cambio queda pendiente de confirmación; el destino vigente se mantiene.", required: true, maxLength: 254, type: "email" },
    { key: "billingContactName", label: "Contacto de facturación", required: false, maxLength: 120 },
    { key: "privacyContactEmail", label: "Correo para ejercer derechos", required: true, maxLength: 254, type: "email" },
  ] as LegalFieldSpec[],
  provinces: [
    "Araba/Álava", "Albacete", "Alicante/Alacant", "Almería", "Ávila", "Badajoz", "Illes Balears", "Barcelona", "Burgos", "Cáceres", "Cádiz", "Castellón/Castelló", "Ciudad Real", "Córdoba", "A Coruña", "Cuenca", "Girona", "Granada", "Guadalajara", "Gipuzkoa", "Huelva", "Huesca", "Jaén", "León", "Lleida", "La Rioja", "Lugo", "Madrid", "Málaga", "Murcia", "Navarra", "Ourense", "Asturias", "Palencia", "Las Palmas", "Pontevedra", "Salamanca", "Santa Cruz de Tenerife", "Cantabria", "Segovia", "Sevilla", "Soria", "Tarragona", "Teruel", "Toledo", "Valencia/València", "Valladolid", "Bizkaia", "Zamora", "Zaragoza", "Ceuta", "Melilla",
  ].map((name, index) => ({ code: String(index + 1).padStart(2, "0"), name })),
  verificationLabels: { pending: "Pendiente de verificación", verified: "Identidad verificada", rejected: "Revisión necesaria" },
  privacy: {
    noticeUrl: null as string | null,
    noticeVersion: null as string | null,
    summary: "La organización gestiona el acceso de sus personas. La base legal y los plazos deben constar en su aviso de privacidad. La baja del acceso no implica borrar las facturas sujetas a conservación legal.",
  },
};

export const initialGeneralSettings: import("../legal").GeneralSettings = {
  name: "Norvia Distribución",
  legalName: "Norvia Distribución, S.L.",
  taxId: "B86412533",
  fiscalAddress: { line1: "Av. de la Industria 14", line2: "", postalCode: "28823", city: "Coslada", provinceCode: "28", countryCode: "ES" },
  billingEmail: "facturacion@example.com",
  billingContactName: "",
  privacyContactEmail: "privacidad@example.com",
  cutoff: "13:00",
  picking: "FEFO",
  fefo: true,
};

export const initialLegalProfile: import("../legal").LegalProfileState = {
  organizationId: "norvia", version: 1, effectiveAt: null, verification: "pending",
  pendingBillingEmail: null, legacyAddress: null, requests: [], history: [],
};

export const roleLevels = [
  "Sin acceso",
  "Solo consulta",
  "Operario",
  "Responsable",
  "Administración",
];

export const rolePolicy = { noAccess: "Sin acceso", administrator: "Administración", manager: "Responsable" };
