import { afterEach, describe, expect, it, vi } from "vitest";
import { isUuid, newUuid } from "./uuid";

const real = globalThis.crypto;

afterEach(() => vi.unstubAllGlobals());

describe("uuid", () => {
  it("reconoce solo UUID v4 en minúsculas y con guiones", () => {
    expect(isUuid("7973966a-63d8-435a-bcd3-7a2da852d556")).toBe(true);
    expect(isUuid("7973966A-63D8-435A-BCD3-7A2DA852D556")).toBe(false);
    expect(isUuid("7973966a-63d8-135a-bcd3-7a2da852d556")).toBe(false);
    expect(isUuid("7973966a63d8435abcd37a2da852d556")).toBe(false);
    expect(isUuid("ORG-0412")).toBe(false);
    expect(isUuid(null)).toBe(false);
  });

  it("newUuid genera UUID v4 distintos", () => {
    const ids = Array.from({ length: 50 }, () => newUuid());
    expect(ids.every(isUuid)).toBe(true);
    expect(new Set(ids).size).toBe(50);
  });

  it.each([
    ["sin randomUUID", { getRandomValues: (b: Uint8Array<ArrayBuffer>) => real.getRandomValues(b) }],
    ["sin crypto", undefined],
  ])("respaldo %s", (_, fake) => {
    vi.stubGlobal("crypto", fake);
    const ids = Array.from({ length: 50 }, () => newUuid());
    expect(ids.every(isUuid)).toBe(true);
    expect(new Set(ids).size).toBe(50);
  });
});
