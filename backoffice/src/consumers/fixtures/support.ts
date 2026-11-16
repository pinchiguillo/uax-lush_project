import type { SupportDuration, SupportFixture } from "../../types/support";
import { organizationIds } from "./ids";
import { todayLong } from "./staff";

const durations: SupportDuration[] = [
  { minutes: 15, label: "15 min" },
  { minutes: 30, label: "30 min" },
  { minutes: 60, label: "1 h" },
];

export const support: SupportFixture = {
  session: {
    orgId: organizationIds["ORG-0412"],
    person: "Lucía Martín",
    minutes: 18,
    startedAt: "12:08",
  },
  client: {
    orgs: [
      { orgId: organizationIds["ORG-0412"], role: "Administradora" },
      { orgId: organizationIds["ORG-0377"], role: "Responsable de almacén" },
      { orgId: organizationIds["ORG-0466"], role: "Solo consulta" },
    ],
    warehouseRoles: {
      "MAD-01": "Responsable",
      "BCN-02": "Responsable",
      "VLC-03": "Operario",
      "SVQ-04": "Solo consulta",
    },
    counts: { lotes: 14, recepciones: 11, retraso: 23, traspasos: 3, recuentos: 2 },
    panel: {
      date: todayLong.toLowerCase(),
      updated: "Actualizado hace 2 min",
      unread: 3,
      occupancyAlert: 85,
    },
    kpis: [
      {
        label: "Valor del inventario",
        value: "2,48",
        unit: "M€",
        meta: "+3,2 % frente a la semana pasada",
        icon: "trending-up",
      },
      {
        key: "occupancy",
        label: "Ocupación media",
        value: "",
        unit: "%",
        meta: "",
        icon: "warning",
        tone: "warning",
      },
      {
        key: "late",
        label: "Expediciones de hoy",
        value: "412",
        unit: "de 538",
        meta: "",
        icon: "warning",
        tone: "warning",
      },
      {
        label: "Artículos bajo mínimo",
        value: "37",
        meta: "12 sin stock",
        icon: "alert",
        tone: "danger",
      },
    ],
    attention: [
      {
        tone: "danger",
        title: ["10 artículos sin stock en ", { warehouse: "SVQ-04", tone: 4 }],
        text: "31 pedidos de hoy no se pueden preparar. BCN-02 tiene stock de 8 de esos artículos.",
        action: "Proponer traspasos",
        readOnly: true,
      },
      {
        tone: "warning",
        late: true,
        title: [],
        text: "Han pasado la hora de corte de las 13:00. La mayoría están en MAD-01 (9) y SVQ-04 (8).",
        action: "Ver expediciones",
      },
      {
        tone: "transit",
        title: ["Traspaso ", { code: "TR-0418" }, " sin recoger: "],
        route: [
          { warehouse: "VLC-03", tone: 3 },
          { warehouse: "MAD-01", tone: 1 },
        ],
        text: "La salida estaba prevista el viernes y el transportista no ha confirmado la recogida.",
        action: "Ver traspaso",
      },
    ],
    activity: [
      {
        who: "Irene Campos",
        staffIcon: "eye",
        asSession: true,
        text: [", del equipo de Estiba, entró como soporte con la vista de "],
        meta: "Solo lectura, hace 12 min",
      },
      {
        who: "Jorge Ruiz",
        text: [" configuró la verificación en dos pasos en un móvil nuevo"],
        meta: "Hace 15 min",
      },
      {
        who: "Irene Campos",
        staffIcon: "shield",
        text: [", del equipo de Estiba, restableció la verificación en dos pasos de Jorge Ruiz"],
        meta: "Hace 27 min",
      },
      {
        who: "Ana Soler",
        text: [
          " ajustó −4 uds de ",
          { code: "CJ-6040-DC" },
          " por rotura en ",
          { warehouse: "MAD-01", tone: 1 },
        ],
        meta: "Hace 1 h",
      },
    ],
  },
  setup: {
    [organizationIds["ORG-0412"]]: {
      reason: "SOP-2291: no le aparece el traspaso TR-0418 en MAD-01",
      minutes: 30,
      durations,
    },
  },
  setupDefault: { reason: "", minutes: 30, durations },
};
