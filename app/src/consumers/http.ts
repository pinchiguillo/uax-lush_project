import { getAccessToken, onUnauthorized } from "./session";

export class ApiError extends Error {
  status: number;
  detail: string;
  fields: Record<string, string>;
  constructor(status: number, message: string, detail = "", fields: Record<string, string> = {}) {
    super(message);
    this.status = status;
    this.detail = detail;
    this.fields = fields;
  }
}

// {lines: [{}, {x: [m]}]} → {"lines.1.x": m}: la primera cadena de cada rama.
export function toFieldErrors(body: unknown, prefix = ""): Record<string, string> {
  const out: Record<string, string> = {};
  if (typeof body === "string") return prefix ? { [prefix]: body } : out;
  if (body === null || typeof body !== "object") return out;
  for (const [key, value] of Object.entries(body)) {
    if (key === "detail" && !prefix) continue;
    const path = prefix ? `${prefix}.${key}` : key;
    if (Array.isArray(value) && typeof value[0] === "string") out[path] = value[0];
    else Object.assign(out, toFieldErrors(value, path));
  }
  return out;
}

const COLLISION = "La operación ha chocado con otra; vuelve a intentarla.";
const SETTINGS_VERSION = "Los ajustes han cambiado desde que se cargaron.";
const PROTECTED = "Otros datos todavía usan esta fila.";
const RETRY_DELAYS = [150, 300];
// El máximo que admite la paginación de la API (common.api.Pagination.max_limit).
const PAGE_SIZE = 200;
// Peticiones a la vez por listado: lo bastante para no esperar página a página sin saturar la API.
const PARALLEL_PAGES = 4;
const NETWORK = "No se pudo conectar con el servidor.";

type Config = {
  baseUrl: string;
  getToken(): Promise<string>;
  headers?(): Record<string, string>;
  onUnauthorized(): void;
  fetch?: typeof fetch;
};

export function createHttp(c: Config) {
  const doFetch = c.fetch ?? ((...args: Parameters<typeof fetch>) => fetch(...args));

  async function send(method: string, path: string, body?: unknown, form?: FormData): Promise<Response> {
    const headers: Record<string, string> = { Authorization: `Bearer ${await c.getToken()}`, ...c.headers?.() };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    const init = { method, headers, body: form ?? (body === undefined ? undefined : JSON.stringify(body)) };
    for (let attempt = 0; ; attempt++) {
      let res: Response;
      try {
        res = await doFetch(c.baseUrl + path, init);
      } catch {
        throw new ApiError(0, NETWORK);
      }
      if (res.ok) return res;
      const data = await res.json().catch(() => ({}));
      const detail: string = typeof data?.detail === "string" ? data.detail : "";
      if (res.status === 409 && detail === COLLISION && attempt < RETRY_DELAYS.length) {
        await new Promise((r) => setTimeout(r, RETRY_DELAYS[attempt]));
        continue;
      }
      throw toError(res.status, detail, data);
    }
  }

  function toError(status: number, detail: string, data: unknown) {
    if (status === 401) {
      // Sin reintento: onUnauthorized redirige a auth, o lanza si el token es recién llegado para cortar el bucle.
      try {
        c.onUnauthorized();
      } catch (error) {
        return new ApiError(status, error instanceof Error ? error.message : "No se ha podido validar la sesión", detail);
      }
      return new ApiError(status, "Tu sesión ha caducado.", detail);
    }
    if (status === 400) {
      const fields = toFieldErrors(data);
      return new ApiError(status, Object.values(fields)[0] ?? (detail || "Solicitud no válida."), detail, fields);
    }
    const messages: Record<number, string> = {
      403: "No tienes permiso para esta acción.",
      404: "No existe o no pertenece a esta organización.",
    };
    if (status === 409) {
      if (detail === SETTINGS_VERSION) return new ApiError(status, "Los datos han cambiado. Recarga antes de guardar.", detail);
      if (detail === PROTECTED) return new ApiError(status, "No se puede borrar: otros datos lo usan.", detail);
      return new ApiError(status, detail || "Conflicto con otra operación.", detail);
    }
    return new ApiError(status, messages[status] ?? (status === 503 ? NETWORK : detail || `Error ${status}.`), detail);
  }

  const parse = async <T>(res: Response) => (res.status === 204 ? undefined : await res.json()) as T;

  return {
    async request<T>(method: string, path: string, body?: unknown): Promise<T> {
      return parse<T>(await send(method, path, body));
    },
    // La primera página dice cuántas hay; el resto se pide en paralelo, de PARALLEL_PAGES en PARALLEL_PAGES.
    async list<T>(path: string): Promise<T[]> {
      const sep = path.includes("?") ? "&" : "?";
      const page = (offset: number) => this.request<{ count: number; results: T[] }>("GET", `${path}${sep}limit=${PAGE_SIZE}&offset=${offset}`);
      const first = await page(0);
      const rows = [...first.results];
      // El paso es lo que de verdad devolvió el servidor, que puede dar menos filas de las pedidas.
      const step = first.results.length;
      const offsets: number[] = [];
      if (step) for (let offset = step; offset < first.count; offset += step) offsets.push(offset);
      for (let i = 0; i < offsets.length; i += PARALLEL_PAGES) {
        for (const next of await Promise.all(offsets.slice(i, i + PARALLEL_PAGES).map(page))) rows.push(...next.results);
      }
      return rows;
    },
    async upload<T>(path: string, file: Blob, method = "PUT"): Promise<T> {
      const form = new FormData();
      form.append("file", file);
      return parse<T>(await send(method, path, undefined, form));
    },
  };
}

// La organización activa viaja en cada petición; la fija la sesión.
let activeOrg = "";
export const setActiveOrg = (id: string) => { activeOrg = id; };

type Env = { VITE_API_URL?: string };
export const api = createHttp({
  // `make build` puede pasar VITE_API_URL vacía: con `||` también cae a la URL por defecto.
  baseUrl: (import.meta.env as Env).VITE_API_URL || "http://localhost:8100",
  getToken: getAccessToken,
  headers: (): Record<string, string> => (activeOrg ? { "X-Organization": activeOrg } : {}),
  onUnauthorized,
});
