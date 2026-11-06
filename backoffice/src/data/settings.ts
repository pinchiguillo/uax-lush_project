import type { PlatformPlanConfig } from "../types";

export const platformPlans: PlatformPlanConfig[] = [
  {
    name: "Básico",
    monthlyEur: 49,
    maxWarehouses: 1,
    maxPeople: 3,
    trialDays: 14,
    supportSla: "Correo en < 24 h laborables",
    activeOrgs: 38,
  },
  {
    name: "Profesional",
    monthlyEur: 149,
    maxWarehouses: 3,
    maxPeople: 10,
    trialDays: 14,
    supportSla: "Prioritario en < 4 h laborables",
    activeOrgs: 64,
  },
  {
    name: "Empresa",
    monthlyEur: 449,
    maxWarehouses: 10,
    maxPeople: 50,
    trialDays: 30,
    supportSla: "Gestor dedicado + SLA < 1 h",
    activeOrgs: 18,
  },
];
