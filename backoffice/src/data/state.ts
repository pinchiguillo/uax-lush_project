import * as seed from "./index";
import { context, roleTone } from "./context";
import type { OrganizationNote } from "../types";

export const initialState = () => ({
  ...structuredClone(context),
  authenticated: true,
  roleTone: { ...roleTone },
  organizations: seed.organizations.map((o) => ({ ...o })),
  invoices: seed.invoices.map((i) => ({ ...i, status: i.status ?? (i.next ? "Reintentando" as const : "Fallida" as const) })),
  events: seed.events.map((e) => ({ ...e })),
  people: seed.people.map((p) => ({ ...p })),
  staffMembers: seed.staffMembers.map((s) => ({
    ...s,
    capabilities: [...s.capabilities],
  })),
  platformPlans: seed.platformPlans.map((p) => ({ ...p })),
  orgNotesById: {
    "ORG-0412": [
      { text: "Lucía prefiere que la avisemos por correo antes de entrar en su cuenta, salvo urgencias.", author: "Sara Llorente", pinned: true },
      { text: "Preguntan por la integración con su ERP. Aún no hay fecha: no prometer nada.", author: "Sara Llorente", pinned: false },
    ],
  } as Record<string, OrganizationNote[]>,
  orgWarehousesById: {
    "ORG-0412": [
      { code: "MAD-01", name: "Coslada", locs: "4.200", occ: 86, people: 8 },
      {
        code: "BCN-02",
        name: "Zona Franca",
        locs: "3.600",
        occ: 71,
        people: 6,
      },
      { code: "VLC-03", name: "Riba-roja", locs: "2.400", occ: 64, people: 4 },
      {
        code: "SVQ-04",
        name: "Dos Hermanas",
        locs: "1.800",
        occ: 96,
        people: 3,
      },
    ],
  } as Record<
    string,
    { code: string; name: string; locs: string; occ: number; people: number }[]
  >,
  platformSettings: {
    nearLimitRatio: 0.9,
    supportDurations: [15, 30, 60],
    suspensionRule: "Tras el 4.º intento fallido (día 21)",
    cancellationRule: "30 días después de la suspensión",
    suspendedAccess: "Durante la suspensión la organización conserva acceso de solo consulta a su inventario y facturas para facilitar la regularización.",
    passwordLinkPolicy: "30 minutos (un solo uso, revoca sesiones activas al guardar)",
    hardwareKeyPolicy: "Obligatoria para Soporte y Administración",
    roleChangePolicy: "El cambio de rol interno exige firma de dos personas de Administración en el backend.",
    supportEditPolicy: "Necesitas el permiso Soporte avanzado o que te lo autorice alguien que lo tenga.",
    paymentGatewayStatus: "Pendiente de conexión en backend",
    defaultAuditPeriod: 7,
    defaultSupportDuration: "30",
    requireTicket: true,
    requireDualAuth: true,
    maxInvoiceAttempts: 4,
    retryDays: "7, 14, 21",
    invoiceSeries: "FAC-2026-",
    defaultVat: "21 %",
  },
  dashboardTrials: [
    { name: "Mercado Hostelero del Sur", plan: "Profesional", ends: "30 oct", steps: 4 },
    { name: "Conservas Arnela", plan: "Profesional", ends: "3 nov", steps: 2 },
    { name: "Logística Duero", plan: "Profesional", ends: "5 nov", steps: 3 },
    { name: "Talleres Iruña", plan: "Profesional", ends: "6 nov", steps: 1 },
    { name: "Hortícola del Segura", plan: "Profesional", ends: "9 nov", steps: 0 },
  ],
  dashboardAttention: [
    {
      tone: "danger" as const,
      title: "Cobro fallido de Transportes Ferrán",
      detail:
        "La tarjeta ha caducado y van 2 intentos de 4. El siguiente es el miércoles 28 oct.",
      cta: "Ver cobro",
      to: "/billing",
    },
    {
      tone: "danger" as const,
      title: "Frío Levante lleva 3 días suspendida",
      detail:
        "No ha pagado la factura de septiembre tras 4 intentos. Si no se resuelve, pasa a baja el 22 nov.",
      cta: "Ver cobro",
      to: "/billing",
    },
    {
      tone: "warning" as const,
      title: "La prueba de Mercado Hostelero del Sur termina el viernes",
      detail:
        "Usan 3 de 3 almacenes y ya han importado 1.840 artículos. Lleva la cuenta Óscar Pita.",
      cta: "Ver organización",
      to: "/organizations/ORG-0518",
    },
    {
      tone: "warning" as const,
      title: "Agroval Cooperativa pide más personas",
      detail:
        "Tienen 9 de 10 en el plan Profesional. Lo pidió Jorgina Sala, su administradora, el viernes por correo.",
      cta: "Ver organización",
      to: "/organizations/ORG-0398",
    },
    {
      tone: "warning" as const,
      title: "Tienes una sesión de soporte abierta en Norvia Distribución",
      detail: "En solo lectura, como Lucía Martín. Quedan 18 min.",
      cta: "Ver vista previa de soporte",
      to: "/support-preview",
    },
  ],
  loading: false,
  error: null as string | null,
  updatedAt: new Date().toISOString(),
});

