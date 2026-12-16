import type { AccountManager, OrganizationCatalog } from "../../types";
import { managerIds } from "./ids";

/* Planes de ejemplo del prototipo; los límites coinciden con los de las organizaciones. */
export const organizationCatalog: OrganizationCatalog = {
  plans: [
    { name: "Básico", warehouses: 1, people: 5, price: 49 },
    { name: "Profesional", warehouses: 3, people: 10, price: 149 },
    { name: "Empresa", warehouses: 10, people: 50, price: 449 },
  ],
  provinces: [
    "A Coruña", "Álava", "Albacete", "Alicante", "Almería", "Asturias", "Ávila",
    "Badajoz", "Barcelona", "Bizkaia", "Burgos", "Cáceres", "Cádiz", "Cantabria",
    "Castellón", "Ceuta", "Ciudad Real", "Córdoba", "Cuenca", "Gipuzkoa", "Girona",
    "Granada", "Guadalajara", "Huelva", "Huesca", "Illes Balears", "Jaén", "La Rioja",
    "Las Palmas", "León", "Lleida", "Lugo", "Madrid", "Málaga", "Melilla", "Murcia",
    "Navarra", "Ourense", "Palencia", "Pontevedra", "Salamanca",
    "Santa Cruz de Tenerife", "Segovia", "Sevilla", "Soria", "Tarragona", "Teruel",
    "Toledo", "Valencia", "Valladolid", "Zamora", "Zaragoza",
  ],
  trialEnds: "9 nov",
};

export const accountManagers: AccountManager[] = [
  { id: managerIds["Óscar Pita"], name: "Óscar Pita", email: "oscar.pita@example.com" },
  { id: managerIds["Sara Llorente"], name: "Sara Llorente", email: "sara.llorente@example.com" },
];

/* Plazo de la plataforma para el cambio de gestor. */
export const accountPolicy = { ownerTransferDays: 7 };

export const supportDurations = [
  { minutes: 15, label: "15 min" },
  { minutes: 30, label: "30 min" },
  { minutes: 60, label: "1 h" },
];
