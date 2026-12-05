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

  it("los demás errores se siguen mostrando", async () => {
    expect(await outcome(fail("InvalidPasswordException"))).toBe(
      "La contraseña no cumple los requisitos de seguridad.",
    );
    fetchMock.mockRejectedValue(new TypeError("offline"));
    expect(await trySignUp("a@b.c", "pass1234")).toBe("No se ha podido conectar con el servidor de acceso.");
  });
});
