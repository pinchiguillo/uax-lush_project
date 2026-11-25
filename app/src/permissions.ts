import { roleLevels } from "./consumers/fixtures/settings";
export { roleLevels };
export function allowedWarehouseRoles(role: string) {
  return roleLevels.slice(0, roleLevels.indexOf(role) + 1);
}
