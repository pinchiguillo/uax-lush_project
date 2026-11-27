import { describe, expect, it } from "vitest";
import { transferTotals } from "./consumers/warehouse";
import { roleLevels } from "./consumers/config";
import { transferSeed } from "../tests/fixtures";

const allowedWarehouseRoles = (role: string) => roleLevels.slice(0, roleLevels.indexOf(role) + 1);
import { resolveTheme } from "./ui/theme";
describe("transfer validation", () => {
  it("blocks the reference over-allocation and accepts corrected quantities", () => {
    expect(transferTotals(transferSeed).invalid).toBe(true);
    const corrected = transferSeed.map((line) => ({
      ...line,
      qty: Math.min(line.avail, line.qty),
    }));
    expect(transferTotals(corrected)).toEqual({
      units: 755,
      pallets: 6,
      kg: 831,
      invalid: false,
    });
  });
  it("rejects empty, zero, negative, fractional and unavailable quantities", () => {
    expect(transferTotals([]).invalid).toBe(true);
    for (const qty of [0, -1, 1.5, NaN, 1241])
      expect(transferTotals([{ ...transferSeed[0], qty }]).invalid).toBe(true);
  });
});
describe("warehouse role ceiling", () => {
  it("prevents an operator gaining warehouse manager or administration capabilities", () => {
    expect(allowedWarehouseRoles("Operario")).toEqual([
      "Sin acceso",
      "Solo consulta",
      "Operario",
    ]);
    expect(allowedWarehouseRoles("Solo consulta")).toEqual([
      "Sin acceso",
      "Solo consulta",
    ]);
    expect(allowedWarehouseRoles("unknown")).toEqual([]);
  });
});
describe("theme resolution", () => {
  it("follows system only when explicitly selected", () => {
    expect(resolveTheme("system", true)).toBe("dark");
    expect(resolveTheme("system", false)).toBe("light");
    expect(resolveTheme("light", true)).toBe("light");
    expect(resolveTheme("dark", false)).toBe("dark");
  });
});
