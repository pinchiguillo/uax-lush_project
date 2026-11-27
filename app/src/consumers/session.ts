// Stub de sesión con las firmas acordadas con #84; se sustituye al rebasar sobre esa rama.
type Env = { VITE_AUTH_URL?: string };
const authUrl = () => (import.meta.env as Env).VITE_AUTH_URL ?? "";

export async function getAccessToken(): Promise<string> {
  // El guard va en la llamada para que el build de producción elimine el import dinámico.
  if (import.meta.env.DEV && import.meta.env.MODE !== "test") {
    return (await import("./dev-cognito")).devIdToken();
  }
  window.location.assign(authUrl());
  return new Promise<string>(() => {});
}

export function onUnauthorized(): void {
  window.location.assign(authUrl());
}

export function logout(): void {
  window.location.assign(`${authUrl()}/logout`);
}
