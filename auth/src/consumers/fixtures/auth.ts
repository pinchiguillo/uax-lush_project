import type { AuthState } from "../../types";

export const initialAuthState = (): AuthState => ({
  authenticated: false,
  brand: { name: "Estiba" },
  security: { passwordMinLength: 8, mfaDigits: 6, linkExpiryMinutes: 30 },
});
