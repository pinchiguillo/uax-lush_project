import type { PlanSummary } from "../../src/types";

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

export const initialPlanSummary: PlanSummary = {
  name: "Plan Empresa",
  description: "Hasta 10 almacenes y 50 personas · Renovación mensual",
  status: "Al corriente de pago",
  maxWarehouses: 10,
  maxPeople: 50,
  activePeopleCount: 18,
};

export const initialGeneralSettings: import("../../src/consumers/legal").GeneralSettings = {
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

export const initialLegalProfile: import("../../src/consumers/legal").LegalProfileState = {
  organizationId: "norvia", version: 1, effectiveAt: null, verification: "pending",
  pendingBillingEmail: null, legacyAddress: null, requests: [], history: [],
};

