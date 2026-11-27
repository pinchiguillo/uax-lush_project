import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authConsumer, handoffUrl, safeReturnTo } from "./auth";
import { CognitoError } from "./cognito";

const KEY = "estiba-auth-v3";
let store: Map<string, string>;
let fetchMock: ReturnType<typeof vi.fn>;

const ok = (body: object) => ({ ok: true, json: async () => body });
const fail = (type: string) => ({ ok: false, json: async () => ({ __type: type }) });
const lastCall = () => {
  const [, init] = fetchMock.mock.calls.at(-1)!;
  return { target: init.headers["X-Amz-Target"], body: JSON.parse(init.body) };
};

beforeEach(() => {
  store = new Map();
  vi.stubGlobal("localStorage", {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
  });
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  vi.stubEnv("VITE_COGNITO_ENDPOINT", "http://cognito.test/");
  vi.stubEnv("VITE_COGNITO_CLIENT_ID", "client123");
  vi.stubEnv("VITE_APP_URL", "http://localhost:5190");
  vi.stubEnv("VITE_BACKOFFICE_URL", "http://localhost:5191");
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("authConsumer", () => {
  it("envía el X-Amz-Target y el ClientId correctos, sin SecretHash", async () => {
    fetchMock.mockResolvedValue(ok({ AuthenticationResult: { IdToken: "id", RefreshToken: "r" } }));
    await authConsumer.login("a@b.c", "pass1234");
    expect(lastCall().target).toBe("AWSCognitoIdentityProviderService.InitiateAuth");
    expect(lastCall().body).toMatchObject({ ClientId: "client123", AuthFlow: "USER_PASSWORD_AUTH" });
    expect(JSON.stringify(lastCall().body)).not.toContain("SecretHash");

    fetchMock.mockResolvedValue(ok({}));
    const ops: [() => Promise<unknown>, string][] = [
      [() => authConsumer.forgotPassword("a@b.c"), "ForgotPassword"],
      [() => authConsumer.confirmForgotPassword("a@b.c", "1", "p"), "ConfirmForgotPassword"],
      [() => authConsumer.signUp("a@b.c", "p"), "SignUp"],
      [() => authConsumer.confirmSignUp("a@b.c", "1"), "ConfirmSignUp"],
      [() => authConsumer.logout(), "RevokeToken"],
    ];
    for (const [run, op] of ops) {
      await run();
      expect(lastCall().target).toBe(`AWSCognitoIdentityProviderService.${op}`);
      expect(lastCall().body.ClientId).toBe("client123");
    }
  });

  it("login correcto guarda el refresh token", async () => {
    fetchMock.mockResolvedValue(ok({ AuthenticationResult: { IdToken: "id", RefreshToken: "r1" } }));
    expect(await authConsumer.login("a@b.c", "pass1234")).toEqual({ idToken: "id" });
    expect(JSON.parse(store.get(KEY)!)).toEqual({ refreshToken: "r1", email: "a@b.c" });
  });

  it.each(["SOFTWARE_TOKEN_MFA", "NEW_PASSWORD_REQUIRED"])(
    "el reto %s se devuelve y la session no se escribe en el almacenamiento",
    async (challenge) => {
      fetchMock.mockResolvedValue(ok({ ChallengeName: challenge, Session: "SECRET-SESSION" }));
      expect(await authConsumer.login("a@b.c", "pass1234")).toEqual({ challenge });
      expect([...store.values()].join()).not.toContain("SECRET-SESSION");
      expect(authConsumer.hasChallenge()).toBe(true);
    },
  );

  it("NotAuthorized y UserNotFound dan el mismo mensaje en español", async () => {
    const msg = async (type: string) => {
      fetchMock.mockResolvedValue(fail(type));
      return authConsumer.login("a@b.c", "pass1234").catch((e: CognitoError) => e.message);
    };
    const a = await msg("NotAuthorizedException");
    expect(a).toBe(await msg("UserNotFoundException"));
    expect(a).toContain("incorrectos");
  });

  it("resume conserva el refresh token anterior si la respuesta no trae uno nuevo", async () => {
    store.set(KEY, JSON.stringify({ refreshToken: "old", email: "a@b.c" }));
    fetchMock.mockResolvedValue(ok({ AuthenticationResult: { IdToken: "id2" } }));
    expect(await authConsumer.resume()).toBe("id2");
    expect(lastCall().body.AuthFlow).toBe("REFRESH_TOKEN_AUTH");
    expect(JSON.parse(store.get(KEY)!).refreshToken).toBe("old");
  });

  it("resume borra el almacenamiento si falla", async () => {
    store.set(KEY, JSON.stringify({ refreshToken: "old", email: "a@b.c" }));
    fetchMock.mockResolvedValue(fail("NotAuthorizedException"));
    await expect(authConsumer.resume()).rejects.toBeInstanceOf(CognitoError);
    expect(store.has(KEY)).toBe(false);
  });

  it("logout llama a RevokeToken y borra aunque falle", async () => {
    store.set(KEY, JSON.stringify({ refreshToken: "old", email: "a@b.c" }));
    fetchMock.mockResolvedValue(fail("InternalErrorException"));
    await authConsumer.logout();
    expect(lastCall()).toMatchObject({
      target: "AWSCognitoIdentityProviderService.RevokeToken",
      body: { Token: "old" },
    });
    expect(store.has(KEY)).toBe(false);
  });

  it("ForgotPassword con UserNotFound no lanza", async () => {
    fetchMock.mockResolvedValue(fail("UserNotFoundException"));
    await expect(authConsumer.forgotPassword("x@y.z")).resolves.toBeUndefined();
  });

  it("ExpiredCodeException llega con su código (lleva a ExpiredLink)", async () => {
    fetchMock.mockResolvedValue(fail("ExpiredCodeException"));
    await expect(authConsumer.confirmForgotPassword("a@b.c", "1", "p")).rejects.toMatchObject({
      code: "ExpiredCodeException",
    });
  });
});

describe("safeReturnTo y handoffUrl", () => {
  it.each([
    ["http://localhost:5190/inventario?x=1#frag", "http://localhost:5190/inventario?x=1"],
    ["http://localhost:5191/a/b?c=d", "http://localhost:5191/a/b?c=d"],
  ])("acepta %s", (raw, expected) => {
    expect(safeReturnTo(raw)).toBe(expected);
  });

  it.each([
    "https://evil.com",
    "http://localhost:5190.evil.com",
    "//evil.com",
    "javascript:alert(1)",
    "http://localhost:5192",
    "",
    null,
  ])("rechaza %s y cae en la app", (raw) => {
    expect(safeReturnTo(raw)).toBe("http://localhost:5190/");
  });

  it("pone token y state en el fragmento", () => {
    expect(handoffUrl("http://localhost:5191/x?y=1", "a.b.c", "abc_-123")).toBe(
      "http://localhost:5191/x?y=1#id_token=a.b.c&state=abc_-123",
    );
  });

  it.each(["a b", "a&b=1", "x#y", "", "a".repeat(65), null])(
    "con el state %j no hay entrega (sin token)",
    (state) => {
      expect(handoffUrl("http://localhost:5191/", "tok", state)).toBe("http://localhost:5191/");
    },
  );

  it("visita directa: va a la app sin token, así que no hay bucle", () => {
    expect(handoffUrl(null, "tok", null)).not.toContain("#");
  });
});
