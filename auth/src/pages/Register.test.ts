import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { trySignUp } from "./Register";

const ok = (body: object) => ({ ok: true, json: async () => body });
const fail = (type: string) => ({ ok: false, json: async () => ({ __type: type }) });
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// Lo que hace el formulario con la respuesta de SignUp: null es seguir a /verify-email.
const outcome = (response: object) => {
  fetchMock.mockResolvedValue(response);
  return trySignUp("a@b.c", "pass1234");
};

describe("registro", () => {
  it("un correo que ya tiene cuenta sigue igual que uno nuevo: no revela que existe", async () => {
    expect(await outcome(ok({}))).toBeNull();
    expect(await outcome(fail("UsernameExistsException"))).toBeNull();
  });

  it("un correo que ya tiene cuenta recibe un código nuevo, y si falla no cambia nada", async () => {
    for (const resend of [ok({}), fail("InvalidParameterException")]) {
      fetchMock.mockReset().mockResolvedValueOnce(fail("UsernameExistsException")).mockResolvedValueOnce(resend);
      expect(await trySignUp("a@b.c", "pass1234")).toBeNull();
      const [, init] = fetchMock.mock.calls.at(-1)!;
      expect(init.headers["X-Amz-Target"]).toBe("AWSCognitoIdentityProviderService.ResendConfirmationCode");
      expect(JSON.parse(init.body)).toMatchObject({ Username: "a@b.c" });
    }
  });

  it("los demás errores se siguen mostrando", async () => {
    expect(await outcome(fail("InvalidPasswordException"))).toBe(
      "La contraseña no cumple los requisitos de seguridad.",
    );
    fetchMock.mockRejectedValue(new TypeError("offline"));
    expect(await trySignUp("a@b.c", "pass1234")).toBe("No se ha podido conectar con el servidor de acceso.");
  });
});
