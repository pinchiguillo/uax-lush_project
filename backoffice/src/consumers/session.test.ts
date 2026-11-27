import { afterEach, describe, expect, it, vi } from "vitest";

const jwt = (exp: number) => `h.${btoa(JSON.stringify({ exp })).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "")}.s`;
const inSeconds = (s: number) => Math.floor(Date.now() / 1000) + s;

/* Monta location, history y sessionStorage simulados y evalúa session.ts de nuevo. */
async function load({ hash = "", saved = {} as Record<string, string> } = {}) {
  const data = { ...saved };
  const assign = vi.fn();
  const replaceState = vi.fn();
  vi.stubGlobal("location", { origin: "http://localhost:5190", pathname: "/stock", search: "?q=1", hash, assign });
  vi.stubGlobal("history", { replaceState });
  vi.stubGlobal("sessionStorage", {
    getItem: (k: string) => data[k] ?? null,
    setItem: (k: string, v: string) => { data[k] = v; },
    removeItem: (k: string) => { delete data[k]; },
  });
  vi.resetModules();
  return { ...(await import("./session")), data, assign, replaceState };
}
const stored = (token: string, receivedAt = Date.now() - 60_000) => ({ "estiba-token-v1": JSON.stringify({ token, receivedAt }) });

afterEach(() => { vi.unstubAllGlobals(); });

describe("receptor de la entrega", () => {
  it("con el state correcto guarda el token y limpia el fragmento", async () => {
    const token = jwt(inSeconds(3600));
    const { data, replaceState } = await load({ hash: `#id_token=${token}&state=abc`, saved: { "estiba-handoff-state": "abc" } });
    expect(JSON.parse(data["estiba-token-v1"]).token).toBe(token);
    expect(data["estiba-handoff-state"]).toBeUndefined();
    expect(replaceState).toHaveBeenCalledWith(null, "", "/stock?q=1");
  });
  it.each([["#id_token=x&state=otro"], ["#id_token=x"]])("con state distinto o ausente (%s) no guarda nada pero limpia el hash", async (hash) => {
    const { data, replaceState } = await load({ hash, saved: { "estiba-handoff-state": "abc" } });
    expect(data["estiba-token-v1"]).toBeUndefined();
    expect(replaceState).toHaveBeenCalledWith(null, "", "/stock?q=1");
  });
  it("carga sin window ni sessionStorage", async () => {
    vi.unstubAllGlobals();
    vi.resetModules();
    await expect(import("./session")).resolves.toBeDefined();
  });
});

describe("getAccessToken", () => {
  it("devuelve el token vigente", async () => {
    const token = jwt(inSeconds(3600));
    const { getAccessToken, assign } = await load({ saved: stored(token) });
    await expect(getAccessToken()).resolves.toBe(token);
    expect(assign).not.toHaveBeenCalled();
  });
  it("con menos de 60 s redirige a auth con return_to y state, sin el token", async () => {
    const { getAccessToken, assign, data } = await load({ saved: stored(jwt(inSeconds(30))) });
    const settled = vi.fn();
    void getAccessToken().then(settled);
    await Promise.resolve();
    expect(settled).not.toHaveBeenCalled();
    const url = new URL(assign.mock.calls[0][0]);
    expect(url.origin + url.pathname).toBe("http://localhost:5192/login");
    expect(url.searchParams.get("return_to")).toBe("http://localhost:5190/stock?q=1");
    expect(url.searchParams.get("state")).toBe(data["estiba-handoff-state"]);
    expect(url.searchParams.get("state")).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
    expect(url.href).not.toContain("id_token");
  });
});

describe("getAccessToken con token recién recibido", () => {
  it.each([["con exp por debajo de 60 s", jwt(inSeconds(30))], ["sin exp legible", "sin.exp.token"]])("rechaza en vez de redirigir %s", async (_n, token) => {
    const { getAccessToken, assign } = await load({ saved: stored(token, Date.now() - 1000) });
    await expect(getAccessToken()).rejects.toThrow("No se ha podido validar la sesión");
    expect(assign).not.toHaveBeenCalled();
  });
});

describe("onUnauthorized", () => {
  it("lanza si el token llegó hace menos de 10 s", async () => {
    const { onUnauthorized, assign } = await load({ saved: stored(jwt(inSeconds(3600)), Date.now() - 1000) });
    expect(() => onUnauthorized()).toThrow("No se ha podido validar la sesión");
    expect(assign).not.toHaveBeenCalled();
  });
  it("si no, borra el token y redirige", async () => {
    const { onUnauthorized, assign, data } = await load({ saved: stored(jwt(inSeconds(3600))) });
    onUnauthorized();
    expect(data["estiba-token-v1"]).toBeUndefined();
    expect(assign).toHaveBeenCalledWith(expect.stringContaining("/login?return_to="));
  });
});

describe("logout", () => {
  it("borra el token y va a /logout con el origen", async () => {
    const { logout, assign, data } = await load({ saved: stored(jwt(inSeconds(3600))) });
    logout();
    expect(data["estiba-token-v1"]).toBeUndefined();
    expect(assign).toHaveBeenCalledWith("http://localhost:5192/logout?return_to=http%3A%2F%2Flocalhost%3A5190");
  });
});
