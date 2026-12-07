import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Logout, autoLogout, fromOwnApp, logOut } from "./Logout";

const KEY = "estiba-auth-v3";
let store: Map<string, string>;
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  store = new Map([[KEY, JSON.stringify({ refreshToken: "r1", email: "a@b.c" })]]);
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  fetchMock = vi.fn().mockResolvedValue({ ok: true, json: async () => ({}) });
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("VITE_APP_URL", "http://localhost:5190");
  vi.stubEnv("VITE_BACKOFFICE_URL", "http://localhost:5191");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

// Sin DOM no corren los efectos: se comprueba qué pinta la página según de dónde se llegue.
const renderFrom = (referrer: string) => {
  vi.stubGlobal("document", { referrer });
  return renderToString(
    <MemoryRouter initialEntries={["/logout"]}>
      <Logout />
    </MemoryRouter>,
  );
};

describe("cierre de sesión", () => {
  it("abrir /logout desde otra web no cierra la sesión: pide confirmarlo con un botón", () => {
    expect(renderFrom("https://evil.example/")).toMatch(/<button[^>]*>Cerrar sesión<\/button>/);
  });

  it("desde la app no pinta la confirmación", () => {
    expect(renderFrom("http://localhost:5190/")).toBe("");
  });

  it("al abrirse desde otra web no revoca el token ni borra la sesión", async () => {
    const navigate = vi.fn();
    await autoLogout("https://evil.example/", navigate, "");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(store.has(KEY)).toBe(true);
    expect(navigate).not.toHaveBeenCalled();
  });

  it("al abrirse desde la app revoca el token sin preguntar, como antes", async () => {
    const navigate = vi.fn();
    await autoLogout("http://localhost:5190/", navigate, "?state=abc");
    const [, init] = fetchMock.mock.calls.at(-1)!;
    expect(init.headers["X-Amz-Target"]).toBe("AWSCognitoIdentityProviderService.RevokeToken");
    expect(store.has(KEY)).toBe(false);
    expect(navigate).toHaveBeenCalledWith({ pathname: "/login", search: "?state=abc" }, { replace: true });
  });

  it.each(["http://localhost:5190/", "http://localhost:5191/organizaciones"])("%s es de app o backoffice", (ref) => {
    expect(fromOwnApp(ref)).toBe(true);
  });

  it.each(["https://evil.example/", "http://localhost:5190.evil.example/", "http://localhost:5192/", ""])(
    "%j no lo es: pide confirmación",
    (ref) => {
      expect(fromOwnApp(ref)).toBe(false);
    },
  );

  it("al confirmar revoca el refresh token y vuelve al login con la misma query", async () => {
    const navigate = vi.fn();
    await logOut(navigate, "?return_to=x&state=abc");
    const [, init] = fetchMock.mock.calls.at(-1)!;
    expect(init.headers["X-Amz-Target"]).toBe("AWSCognitoIdentityProviderService.RevokeToken");
    expect(JSON.parse(init.body)).toMatchObject({ Token: "r1" });
    expect(store.has(KEY)).toBe(false);
    expect(navigate).toHaveBeenCalledWith({ pathname: "/login", search: "?return_to=x&state=abc" }, { replace: true });
  });
});
