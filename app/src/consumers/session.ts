// Stub de sesión con las firmas acordadas con #84; se sustituye al rebasar sobre esa rama.
import { AUTH_URL } from "./sessions";

export async function getAccessToken(): Promise<string> {
  // El guard va en la llamada para que el build de producción elimine el import dinámico.
  if (import.meta.env.DEV && import.meta.env.MODE !== "test") {
    return (await import("./dev-cognito")).devIdToken();
  }
  window.location.assign(AUTH_URL);
  return new Promise<string>(() => {});
}

export function onUnauthorized(): void {
  window.location.assign(AUTH_URL);
}

export function logout(): void {
  window.location.assign(AUTH_URL);
}
