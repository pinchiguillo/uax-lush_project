import { useBackoffice } from "./backoffice";

/* Copia de backend/staff/tests/test_permissions.py::RoleMatrixTests: quién puede escribir qué.
   El servidor es quien manda (un 403 sigue siendo posible); esto solo oculta lo que no se puede usar. */
const RULES = {
  createOrganization: [],
  ownerTransfer: [],
  export: [],
  plan: ["staff:billing"],
  billingDetails: ["staff:billing"],
  suspend: ["staff:billing"],
  retryInvoice: ["staff:billing"],
  personAccess: ["staff:support"],
  support: ["staff:support"],
  notes: ["staff:support", "staff:billing"],
} as const satisfies Record<string, readonly string[]>;

export type Action = keyof typeof RULES;

/* staff:admin pasa siempre. */
export const can = (roles: readonly string[], action: Action) =>
  roles.includes("staff:admin") || RULES[action].some((r) => roles.includes(r));

export function useCan() {
  const { currentStaff } = useBackoffice();
  return (action: Action) => can(currentStaff.roles ?? [], action);
}
