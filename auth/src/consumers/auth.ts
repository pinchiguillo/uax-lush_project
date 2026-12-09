import { useSyncExternalStore } from "react";
import type { AuthState } from "../types";
import { initialAuthState } from "./fixtures/auth";
import * as cognito from "./cognito";

// Solo se guarda el refresh token: el id token viaja a app/backoffice y no se queda aquí.
const AUTH_STORAGE_KEY = "estiba-auth-v3";
const STATE_RE = /^[A-Za-z0-9_-]{1,64}$/;

interface Stored {
  refreshToken: string;
  email: string;
}

function read(): Stored | null {
  try {
    const raw = localStorage.getItem(AUTH_STORAGE_KEY);
    const parsed = raw && JSON.parse(raw);
    return parsed?.refreshToken ? parsed : null;
  } catch {
    return null;
  }
}

function write(value: Stored | null) {
  try {
    if (value) localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(value));
    else localStorage.removeItem(AUTH_STORAGE_KEY);
  } catch {
    /* Sin almacenamiento no hay sesión persistente, pero el login sigue funcionando. */
  }
}

// El reto de MFA o de contraseña nueva vive solo en memoria: la session de Cognito es de un solo uso.
let pending: { challenge: string; session: string; email: string } | null = null;

let authSnapshot: AuthState = initialAuthState();
const authListeners = new Set<() => void>();

function publishAuth(next: AuthState) {
  authSnapshot = next;
  authListeners.forEach((listener) => listener());
}

// Devuelve el id token y guarda el refresh token (conserva el anterior si no llega uno nuevo).
function finish(email: string, result: cognito.AuthResult): string {
  const idToken = result.AuthenticationResult?.IdToken;
  if (!idToken) throw new cognito.CognitoError("UnknownError", "No se ha podido completar la operación.");
  const refreshToken = result.AuthenticationResult?.RefreshToken ?? read()?.refreshToken;
  if (refreshToken) write({ refreshToken, email });
  pending = null;
  publishAuth({ ...authSnapshot, authenticated: true });
  return idToken;
}

function allowedOrigins() {
  const app = import.meta.env.VITE_APP_URL || "http://localhost:5190";
  const backoffice = import.meta.env.VITE_BACKOFFICE_URL || "http://localhost:5191";
  return [app, backoffice].map((u) => new URL(u).origin);
}

/** Origen + ruta + query de return_to si su origen es exactamente app o backoffice; si no, la app. */
export function safeReturnTo(raw: string | null | undefined): string {
  try {
    const url = new URL(raw ?? "");
    if (allowedOrigins().includes(url.origin)) return url.origin + url.pathname + url.search;
  } catch {
    /* Valor vacío o no absoluto: cae en la app. */
  }
  const app = new URL(import.meta.env.VITE_APP_URL || "http://localhost:5190");
  return app.origin + app.pathname + app.search;
}

/** URL de vuelta con el id token en el fragmento. Con un state inválido no hay entrega: va sin token. */
export function handoffUrl(returnTo: string | null | undefined, idToken: string, state: string | null | undefined) {
  const target = safeReturnTo(returnTo);
  if (!state || !STATE_RE.test(state)) return target;
  return `${target}#id_token=${encodeURIComponent(idToken)}&state=${state}`;
}

export const authConsumer = {
  getSnapshot: () => authSnapshot,
  subscribe: (listener: () => void) => {
    authListeners.add(listener);
    return () => {
      authListeners.delete(listener);
    };
  },
  hasSession: () => read() !== null,
  hasChallenge: () => pending !== null,
  /** Devuelve el id token, o el reto pendiente (la session queda en memoria). */
  async login(email: string, password: string): Promise<{ idToken: string } | { challenge: string }> {
    const result = await cognito.signIn(email, password);
    if (result.ChallengeName && result.Session) {
      pending = { challenge: result.ChallengeName, session: result.Session, email };
      return { challenge: result.ChallengeName };
    }
    return { idToken: finish(email, result) };
  },
  /** Responde al reto pendiente: `value` es el código de MFA o la contraseña nueva. */
  async respondChallenge(value: string): Promise<string> {
    if (!pending) throw new cognito.CognitoError("NoChallenge", "La sesión ha caducado. Vuelve a iniciar sesión.");
    const { challenge, session, email } = pending;
    const responses: Record<string, string> =
      challenge === "NEW_PASSWORD_REQUIRED"
        ? { USERNAME: email, NEW_PASSWORD: value }
        : { USERNAME: email, SOFTWARE_TOKEN_MFA_CODE: value };
    return finish(email, await cognito.respondChallenge(challenge, session, responses));
  },
  /** Renueva el id token con el refresh token guardado; si falla, borra la sesión. */
  async resume(): Promise<string> {
    const stored = read();
    if (!stored) throw new cognito.CognitoError("NotAuthorizedException", "No hay sesión.");
    try {
      return finish(stored.email, await cognito.refresh(stored.refreshToken));
    } catch (e) {
      write(null);
      publishAuth({ ...authSnapshot, authenticated: false });
      throw e;
    }
  },
  async forgotPassword(email: string) {
    try {
      await cognito.forgotPassword(email);
    } catch (e) {
      // Se muestra siempre «enviado» para no revelar qué cuentas existen.
      if (!(e instanceof cognito.CognitoError && e.code === "UserNotFoundException")) throw e;
    }
  },
  confirmForgotPassword: cognito.confirmForgotPassword,
  signUp: cognito.signUp,
  confirmSignUp: cognito.confirmSignUp,
  resendConfirmationCode: cognito.resendConfirmationCode,
  /** RevokeToken y borrado local aunque la revocación falle. */
  async logout() {
    const stored = read();
    pending = null;
    try {
      if (stored) await cognito.revoke(stored.refreshToken);
    } catch {
      /* Se borra igualmente: el refresh token ya no se usará desde aquí. */
    } finally {
      write(null);
      publishAuth({ ...authSnapshot, authenticated: false });
    }
  },
  /** Entrega de página completa: el id token va en el fragmento, que no llega a servidores ni logs. */
  deliver(idToken: string, returnTo: string | null, state: string | null) {
    window.location.replace(handoffUrl(returnTo, idToken, state));
  },
};

export function useAuth() {
  return useSyncExternalStore(
    authConsumer.subscribe,
    authConsumer.getSnapshot,
    authConsumer.getSnapshot,
  );
}
