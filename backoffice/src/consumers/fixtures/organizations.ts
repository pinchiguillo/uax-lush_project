import { managerIds, organizationIds, personIds } from "./ids";
import type { OrganizationCode } from "./ids";
import type {
  BillingDetails,
  OrganizationProfile,
  OrganizationRecord,
  OrganizationStatus,
} from "../../types";

const billing = (
  [legalName, cif]: [string, string],
  [address, postalCode, city, province]: [string, string, string, string],
  email: string,
  paymentMethod: string,
): BillingDetails => ({
  legalName,
  cif,
  address,
  postalCode,
  city,
  province,
  email,
  paymentMethod,
});

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/* «Prueba hasta el 30 oct» -> «2026-10-30». */
const trialEnd = (planNote: string) => {
  const m = /(\d+) (\w+)$/.exec(planNote);
  return m
    ? `2026-${String(MONTHS.indexOf(m[2]) + 1).padStart(2, "0")}-${m[1].padStart(2, "0")}`
    : null;
};

const org = (
  code: OrganizationCode,
  name: string,
  cif: string,
  plan: OrganizationRecord["plan"],
  planNote: string,
  status: OrganizationStatus,
  [warehouses, maxWh, people, maxPeople]: [number, number, number, number],
  joined: string,
  last: string,
  owner: string,
  province: string,
  billingDetails: BillingDetails,
): OrganizationRecord => ({
  id: organizationIds[code],
  code,
  name,
  cif,
  plan,
  planNote,
  status,
  warehouses,
  maxWh,
  people,
  maxPeople,
  joined,
  last,
  owner,
  ownerId: managerIds[owner as keyof typeof managerIds],
  province,
  version: 1,
  trialEndsOn: trialEnd(planNote),
  billingDetails,
});

export const organizations: OrganizationRecord[] = [
  org("ORG-0412", "Norvia Distribución", "B86412530", "Empresa", "", "Activa", [4, 10, 18, 50], "12 mar 2025", "Hace 5 min", "Sara Llorente", "Madrid", billing(["Norvia Distribución, S.L.", "B86412530"], ["Av. de la Industria 14", "28823", "Coslada", "Madrid"], "facturacion.norvia@example.com", "Tarjeta acabada en 4242")),
  org("ORG-0341", "Farmadist Noroeste", "B15392847", "Empresa", "", "Activa", [9, 10, 44, 50], "2 dic 2024", "Hace 8 min", "Sara Llorente", "A Coruña", billing(["Farmadist Noroeste, S.L.", "B15392847"], ["Polígono de Sabón, parcela 12", "15142", "Arteixo", "A Coruña"], "facturacion.farmadist@example.com", "Domiciliación bancaria")),
  org("ORG-0377", "Agroval Cooperativa", "F46127890", "Profesional", "", "Activa", [2, 3, 9, 10], "3 feb 2025", "Hace 20 min", "Sara Llorente", "Valencia", billing(["Agroval Cooperativa, S. Coop.", "F46127890"], ["Camino de la Alquería 8", "46980", "Paterna", "Valencia"], "facturacion.agroval@example.com", "Domiciliación bancaria")),
  org("ORG-0326", "Papelera del Turia", "B46900117", "Empresa", "", "Cobro fallido", [6, 10, 31, 50], "16 nov 2024", "Hace 40 min", "Sara Llorente", "Valencia", billing(["Papelera del Turia, S.L.", "B46900117"], ["Camí del Mig 33", "46470", "Catarroja", "Valencia"], "facturacion.papelera-turia@example.com", "Domiciliación bancaria")),
  org("ORG-0738", "Mercado Hostelero del Sur", "B41876230", "Profesional", "Prueba hasta el 30 oct", "En prueba", [3, 3, 6, 10], "16 oct", "Hace 1 h", "Óscar Pita", "Sevilla", billing(["Mercado Hostelero del Sur, S.L.", "B41876230"], ["Calle Parsi 7", "41016", "Sevilla", "Sevilla"], "facturacion.mercado-hostelero@example.com", "Tarjeta acabada en 1881")),
  org("ORG-0198", "Bodegas Ribera Alta", "F09447105", "Profesional", "", "Cobro fallido", [2, 3, 6, 10], "22 abr 2024", "Hace 1 h", "Sara Llorente", "Burgos", billing(["Bodegas Ribera Alta, S. Coop.", "F09447105"], ["Carretera de Valladolid, km 3", "09300", "Roa", "Burgos"], "facturacion.bodegas-ribera@example.com", "Domiciliación bancaria")),
  org("ORG-0466", "Transportes Ferrán", "B50234671", "Básico", "", "Cobro fallido", [1, 1, 4, 5], "14 jun 2025", "Hace 2 h", "Óscar Pita", "Zaragoza", billing(["Transportes Ferrán, S.L.", "B50234671"], ["Polígono Malpica, calle F 14", "50016", "Zaragoza", "Zaragoza"], "facturacion.transportes-ferran@example.com", "Tarjeta acabada en 0119")),
  org("ORG-0749", "Hortícola del Segura", "F30219864", "Profesional", "Prueba hasta el 9 nov", "En prueba", [0, 3, 1, 10], "26 oct", "Hace 3 h", "Óscar Pita", "Murcia", billing(["Hortícola del Segura, S. Coop.", "F30219864"], ["Camino del Reguerón 15", "30008", "Murcia", "Murcia"], "facturacion.horticola-segura@example.com", "Tarjeta acabada en 4242")),
  org("ORG-0731", "Talleres Iruña", "B31578420", "Básico", "Prueba hasta el 6 nov", "En prueba", [1, 1, 1, 5], "9 oct", "Hace 4 h", "Óscar Pita", "Navarra", billing(["Talleres Iruña, S.L.", "B31578420"], ["Polígono Landaben, calle C 6", "31012", "Pamplona", "Navarra"], "facturacion.talleres-iruna@example.com", "Tarjeta acabada en 4242")),
  org("ORG-0484", "Química Nervión", "A48207719", "Profesional", "", "Cobro fallido", [1, 3, 5, 10], "20 jul 2025", "Hace 6 h", "Óscar Pita", "Bizkaia", billing(["Química Nervión, S.A.", "A48207719"], ["Calle Ribera de Axpe 11", "48950", "Erandio", "Bizkaia"], "facturacion.quimica-nervion@example.com", "Domiciliación bancaria")),
  org("ORG-0742", "Conservas Arnela", "A36015842", "Profesional", "Prueba hasta el 3 nov", "En prueba", [1, 3, 1, 10], "20 oct", "23 oct", "Óscar Pita", "Pontevedra", billing(["Conservas Arnela, S.A.", "A36015842"], ["Rúa do Muíño 9", "36940", "Cangas", "Pontevedra"], "facturacion.conservas-arnela@example.com", "Tarjeta acabada en 4242")),
  org("ORG-0219", "Frío Levante", "B03558214", "Profesional", "", "Suspendida", [2, 3, 7, 10], "21 may 2024", "22 oct", "Óscar Pita", "Alicante", billing(["Frío Levante, S.L.", "B03558214"], ["Calle del Cobre 22", "03114", "Alicante", "Alicante"], "facturacion.frio-levante@example.com", "Domiciliación bancaria")),
  org("ORG-0726", "Logística Duero", "B47561082", "Empresa", "Prueba hasta el 5 nov", "En prueba", [3, 10, 12, 50], "22 sep", "22 oct", "Sara Llorente", "Valladolid", billing(["Logística Duero, S.L.", "B47561082"], ["Calle Ferrocarril 18", "47012", "Valladolid", "Valladolid"], "facturacion.logistica-duero@example.com", "Tarjeta acabada en 4242")),
  org("ORG-0184", "Distribuciones Alcor", "B28671380", "Básico", "", "Baja", [1, 1, 2, 5], "11 ago 2024", "11 oct", "Óscar Pita", "Madrid", billing(["Distribuciones Alcor, S.L.", "B28671380"], ["Calle de Embajadores 90", "28045", "Madrid", "Madrid"], "facturacion.distribuciones-alcor@example.com", "Tarjeta acabada en 7777")),
];

/* Totales de la plataforma: la lista de arriba es una muestra de 14. */
export const organizationTotals: Record<"Todas" | OrganizationStatus, number> = {
  Todas: 151,
  Activa: 120,
  "En prueba": 14,
  "Cobro fallido": 4,
  Suspendida: 2,
  Baja: 11,
};

export const organizationProfiles: Record<string, OrganizationProfile> = {
  [organizationIds["ORG-0412"]]: {
    contact: {
      name: "Lucía Martín",
      role: "Administradora",
      email: "lucia.martin@example.com",
    },
    supportPeople: [
      { id: `00000000-0000-4000-8000-000000000000`, label: "Lucía Martín, Administradora" },
      { id: personIds.jr, label: "Jorge Ruiz, Responsable" },
      { id: `00000000-0000-4000-8000-000000000002`, label: "Marta Castro, Responsable" },
      { id: `00000000-0000-4000-8000-000000000003`, label: "Ana Soler, Operaria" },
      { id: `00000000-0000-4000-8000-000000000004`, label: "Pablo Gil, Operario" },
      { id: `00000000-0000-4000-8000-000000000005`, label: "Diego Vidal, Solo consulta" },
    ],
    warehouses: [
      { code: "MAD-01", tone: 1, name: "Coslada", city: "Madrid", locations: 4200, occupancy: 86 },
      { code: "BCN-02", tone: 2, name: "Zona Franca", city: "Barcelona", locations: 3600, occupancy: 71 },
      { code: "VLC-03", tone: 3, name: "Riba-roja", city: "Valencia", locations: 2400, occupancy: 64 },
      { code: "SVQ-04", tone: 4, name: "Dos Hermanas", city: "Sevilla", locations: 1800, occupancy: 96 },
    ],
    activity: [
      {
        who: "Irene Campos",
        staffIcon: "eye",
        text: [", del equipo de Estiba, entró como soporte viendo la aplicación como Lucía Martín"],
        meta: "Solo lectura durante 30 min, SOP-2291. Hace 12 min",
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
        meta: "SOP-2290. Hace 27 min",
      },
      {
        who: "Ana Soler",
        text: [" ajustó −4 uds de ", { code: "CJ-6040-DC" }, " por rotura en ", { warehouse: "MAD-01", tone: 1 }],
        meta: "Hace 1 h",
      },
      {
        who: "Marta Castro",
        text: [" recibió el traspaso ", { code: "TR-0429" }, " en ", { warehouse: "VLC-03", tone: 3 }],
        meta: "Hace 2 h",
      },
    ],
  },
};
