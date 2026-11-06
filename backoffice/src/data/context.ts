import type { BackofficeContext, StaffRole, BadgeTone } from "../types";

export const context: BackofficeContext = {
  brand: { name: "Estiba" },
  session: {
    user: { name: "Irene Campos", email: "irene.campos@estiba.internal", role: "Soporte Estiba", shortRole: "Soporte" },
    organizations: [], organizationName: "Estiba", warehouseCodes: [],
  },
  organizationProfiles: {
    "ORG-0412": { legalName: "Norvia Distribución, S.L.", address: "Av. de la Industria 14, 28823 Coslada (Madrid)", contact: { name: "Lucía Martín", email: "lucia.martin@example.com" } },
  },
  personAccess: { jr: { alert: "6 intentos fallidos del código hoy. Dice que ha cambiado de móvil (SOP-2290).", sessions: ["Chrome", "App de Android"] } },
  supportPeopleByOrg: {
    "ORG-0412": [
      { id: "lm", name: "Lucía Martín", role: "Administradora" },
      { id: "jr", name: "Jorge Ruiz", role: "Responsable" },
      { id: "mc", name: "Marta Castro", role: "Responsable" },
      { id: "as", name: "Ana Soler", role: "Operaria" },
      { id: "pg", name: "Pablo Gil", role: "Operario" },
      { id: "dv", name: "Diego Vidal", role: "Solo consulta" },
    ],
  },
  supportSessions: [{
    organizationId: "ORG-0412", organizationName: "Norvia Distribución", person: "Lucía Martín", staffName: "Irene Campos",
    remainingMinutes: 18, mode: "Solo lectura", warehouseCount: 4,
    metrics: [
      { label: "Valor del inventario", value: "2,48 M€", note: "+3,2 % frente a la semana pasada" },
      { label: "Ocupación media", value: "79 %", note: "2 almacenes por encima del 85 %" },
      { label: "Expediciones de hoy", value: "412", note: "23 con retraso" },
      { label: "Artículos bajo mínimo", value: "37", note: "12 sin stock" },
    ],
    alerts: [
      { tone: "danger", title: "10 artículos sin stock en SVQ-04", detail: "31 pedidos de hoy no se pueden preparar. BCN-02 tiene stock de 8 de esos artículos." },
      { tone: "warning", title: "23 expediciones con retraso", detail: "Han pasado la hora de corte de las 13:00." },
    ],
  }],
  onboardingSteps: ["Almacén creado", "Artículos importados", "Equipo invitado", "Primer movimiento"],
  staffRoles: ["Soporte", "Soporte avanzado", "Gestión de cuentas", "Administración"],
  advancedSupportRoles: ["Soporte avanzado", "Administración"],
  services: [
    { name: "API Django + Postgres 17", description: "Servicio principal de negocio y persistencia (/health y /version activos).", status: "Operativo", tone: "success" },
    { name: "Correo transaccional (verificación y recuperación)", description: "Envío de enlaces de alta, invitaciones y avisos de cobro fallido.", status: "Simulado en demo", tone: "neutral" },
    { name: "Acceso federado OAuth (Google / Microsoft)", description: "Inicio de sesión único para organizaciones cliente.", status: "Pendiente de credenciales", tone: "warning" },
  ],
  auditPeriods: [{ days: 1, label: "Hoy" }, { days: 7, label: "7 días" }, { days: 30, label: "30 días" }],
};

export const roleTone: Record<StaffRole, BadgeTone> = {
  Administración: "primary",
  "Soporte avanzado": "warning",
  Soporte: "neutral",
  "Gestión de cuentas": "success",
};

