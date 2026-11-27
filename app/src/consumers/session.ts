// Sesión de la entrega desde auth/. Mismo fichero en app/ y backoffice/ (no hay paquete compartido).
const TOKEN_KEY = "estiba-token-v1";
const STATE_KEY = "estiba-handoff-state";
const AUTH_URL = (import.meta.env.VITE_AUTH_URL || "http://localhost:5192").replace(/\/+$/, "");
const MIN_LIFE_MS = 60_000;
const LOOP_GUARD_MS = 10_000;

type Stored = { token: string; receivedAt: number };

// Los tests renderizan sin window ni storage (SSR): todo acceso tolera su ausencia.
const store = () => {
  try {
    return typeof sessionStorage === "undefined" ? null : sessionStorage;
  } catch {
    return null;
  }
};
const read = (key: string) => {
  try {
    return store()?.getItem(key) ?? null;
  } catch {
    return null;
  }
};
const write = (key: string, value: string | null) => {
  try {
    if (value === null) store()?.removeItem(key);
    else store()?.setItem(key, value);
  } catch {
    /* Sin almacenamiento no hay sesión que guardar: se volverá a pasar por auth. */
  }
};

const readToken = (): Stored | null => {
  try {
    const parsed = JSON.parse(read(TOKEN_KEY) ?? "null");
    return typeof parsed?.token === "string" && typeof parsed.receivedAt === "number" ? parsed : null;
  } catch {
    return null;
  }
};

// Solo se lee la caducidad; la firma la verifica el backend.
const expiresAt = (token: string) => {
  try {
    const b64 = token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/");
    const exp = JSON.parse(atob(b64)).exp;
    return typeof exp === "number" ? exp * 1000 : 0;
  } catch {
    return 0;
  }
};

const randomState = () => {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  return btoa(String.fromCharCode(...bytes)).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
};

// Receptor: al evaluar el módulo y no en un effect, porque StrictMode los ejecuta dos veces.
function receiveHandoff() {
  if (typeof location === "undefined" || typeof history === "undefined") return;
  const params = new URLSearchParams(location.hash.replace(/^#/, ""));
  const token = params.get("id_token");
  if (token === null) return;
  history.replaceState(null, "", location.pathname + location.search);
  const expected = read(STATE_KEY);
  write(STATE_KEY, null);
  if (token && expected && params.get("state") === expected) {
    write(TOKEN_KEY, JSON.stringify({ token, receivedAt: Date.now() }));
  }
}
receiveHandoff();

function redirectToAuth() {
  const state = randomState();
  write(STATE_KEY, state);
  const returnTo = location.origin + location.pathname + location.search;
  location.assign(`${AUTH_URL}/login?return_to=${encodeURIComponent(returnTo)}&state=${state}`);
}

/** Id token de Cognito (no el access token: trae email verificado) para `Authorization: Bearer`. Si falta o le quedan menos de 60 s, redirige a auth y la promesa no se resuelve; si llegó hace menos de 10 s, la rechaza con Error('No se ha podido validar la sesión'). */
export function getAccessToken(): Promise<string> {
  const stored = readToken();
  if (stored && expiresAt(stored.token) - Date.now() > MIN_LIFE_MS) return Promise.resolve(stored.token);
  // Recién recibido y aun así caducado (reloj desviado o token sin exp): redirigir sería un bucle con auth.
  if (stored && Date.now() - stored.receivedAt < LOOP_GUARD_MS) return Promise.reject(new Error("No se ha podido validar la sesión"));
  redirectToAuth();
  return new Promise(() => {});
}

/** Ante un 401: borra el token y redirige a auth. Si el token llegó hace menos de 10 s, lanza Error('No se ha podido validar la sesión') en vez de redirigir (corta el bucle por client id o issuer mal configurados). Un 503 no es de sesión: no se llama. */
export function onUnauthorized(): void {
  const stored = readToken();
  if (stored && Date.now() - stored.receivedAt < LOOP_GUARD_MS) throw new Error("No se ha podido validar la sesión");
  write(TOKEN_KEY, null);
  redirectToAuth();
}

/** Borra el token y va a `${AUTH_URL}/logout?return_to=<origen>`; auth hace RevokeToken, limpia su almacenamiento aunque falle y muestra /login. */
export function logout(): void {
  write(TOKEN_KEY, null);
  location.assign(`${AUTH_URL}/logout?return_to=${encodeURIComponent(location.origin)}`);
}
