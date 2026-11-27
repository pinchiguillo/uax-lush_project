import { afterEach, describe, expect, it, vi } from "vitest";
import { logout, onUnauthorized } from "./session";

describe("session", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("never_navigates_to_empty_url", () => {
    const assign = vi.fn();
    vi.stubGlobal("window", { location: { assign } });
    onUnauthorized();
    logout();
    expect(assign).toHaveBeenCalledTimes(2);
    for (const [url] of assign.mock.calls) expect(url).toMatch(/^https?:\/\/.+/);
  });
});
