export const roleLevels = [
  "Sin acceso",
  "Solo consulta",
  "Operario",
  "Responsable",
  "Administración",
];
export function allowedWarehouseRoles(role: string) {
  return roleLevels.slice(0, roleLevels.indexOf(role) + 1);
}
