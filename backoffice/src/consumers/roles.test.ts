import { describe, expect, it } from "vitest";
import { type Action, can } from "./roles";

const ANY = ["support", "billing", "admin"];

/* Misma matriz que backend/staff/tests/test_permissions.py::RoleMatrixTests. */
const MATRIX: Record<Action, string[]> = {
  createOrganization: ["admin"],
  plan: ["billing", "admin"],
  billingDetails: ["billing", "admin"],
  suspend: ["billing", "admin"],
  ownerTransfer: ["admin"],
  export: ["admin"],
  notes: ANY,
  personAccess: ["support", "admin"],
  support: ["support", "admin"],
  retryInvoice: ["billing", "admin"],
};

describe("can", () => {
  it.each(Object.entries(MATRIX))("%s solo con los roles de la matriz", (action, allowed) => {
    for (const role of ANY) {
      expect(can([`staff:${role}`], action as Action)).toBe(allowed.includes(role));
    }
  });

  it("sin roles no se puede nada", () => {
    for (const action of Object.keys(MATRIX)) expect(can([], action as Action)).toBe(false);
  });

  it("con varios roles basta uno", () => {
    expect(can(["staff:support", "staff:billing"], "plan")).toBe(true);
    expect(can(["staff:support", "staff:billing"], "export")).toBe(false);
  });
});
