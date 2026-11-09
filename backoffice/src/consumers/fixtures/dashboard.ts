import type { DashboardFixture } from "../../types";
import { organizationIds } from "./ids";
import { todayLong } from "./staff";

export const dashboard: DashboardFixture = {
  dateLabel: todayLong,
  updatedLabel: "Actualizado hace 1 min",
  nearLimit: 9,
  kpiNotes: {
    active: "4 más que hace un mes",
    trials: "1 termina esta semana",
    failed: "2 llevan más de 15 días",
    nearLimit: "Usan el 90 % o más de sus almacenes o personas",
  },
  trials: [
    { orgId: organizationIds["ORG-0738"], ends: "30 oct", steps: 4 },
    { orgId: organizationIds["ORG-0742"], ends: "3 nov", steps: 2 },
    { orgId: organizationIds["ORG-0726"], ends: "5 nov", steps: 3 },
    { orgId: organizationIds["ORG-0731"], ends: "6 nov", steps: 1 },
    { orgId: organizationIds["ORG-0749"], ends: "9 nov", steps: 0 },
  ],
  attention: [
    {
      icon: "alert",
      tone: "danger",
      title: "Cobro fallido de Transportes Ferrán",
      detail:
        "La tarjeta ha caducado y van 2 intentos de 4. El siguiente es el miércoles 28 oct.",
      cta: "Ver cobro",
      to: "/billing",
    },
    {
      icon: "ban",
      tone: "danger",
      title: "Frío Levante lleva 3 días suspendida",
      detail:
        "No ha pagado la factura de septiembre tras 4 intentos. Si no se resuelve, pasa a baja el 22 nov.",
      cta: "Ver cobro",
      to: "/billing",
    },
    {
      icon: "calendar-clock",
      tone: "warning",
      title: "La prueba de Mercado Hostelero del Sur termina el viernes",
      detail:
        "Usan 3 de 3 almacenes y ya han importado 1.840 artículos. Lleva la cuenta Óscar Pita.",
      cta: "Ver organización",
      to: `/organizations/${organizationIds["ORG-0738"]}`,
    },
    {
      icon: "people",
      tone: "primary",
      title: "Agroval Cooperativa pide más personas",
      detail:
        "Tienen 9 de 10 en el plan Profesional. Lo pidió Jorgina Sala, su administradora, el viernes por correo.",
      cta: "Ver organización",
      to: `/organizations/${organizationIds["ORG-0377"]}`,
    },
  ],
};
