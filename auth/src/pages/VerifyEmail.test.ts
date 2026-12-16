import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { authConsumer } from "../consumers/auth";
import { confirmError } from "./VerifyEmail";

const fail = (type: string) => ({ ok: false, json: async () => ({ __type: type }) });
let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// Lo que muestra /verify-email según el error de ConfirmSignUp.
const message = (type: string) => {
  fetchMock.mockResolvedValue(fail(type));
  return authConsumer.confirmSignUp("a@b.c", "123456").catch(confirmError);
};

describe("verificación de correo", () => {
  it.each(["NotAuthorizedException", "CodeMismatchException", "UserNotFoundException", "ExpiredCodeException"])(
    "%s da el mismo mensaje: no revela si el correo tiene cuenta",
    async (type) => {
      expect(await message(type)).toBe("El código no es correcto o ha caducado.");
    },
  );

  it("los demás errores se siguen mostrando", async () => {
    expect(await message("LimitExceededException")).toBe("Demasiados intentos. Espera unos minutos.");
  });
});
