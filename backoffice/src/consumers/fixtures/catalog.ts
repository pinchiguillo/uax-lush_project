import type { AccountManager, OrganizationCatalog } from "../../types";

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
  { name: "Óscar Pita", email: "oscar.pita@example.com" },
  { name: "Sara Llorente", email: "sara.llorente@example.com" },
];

/* Plazos de la plataforma para los cambios de gestor y las bajas. */
export const accountPolicy = { ownerTransferDays: 7, closeRecoveryDays: 30 };
