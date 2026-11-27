import { getAccessToken, onUnauthorized } from "./session";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:8100";
const BASE = `${API_URL}/api/backoffice`;

const PAGE = 200;
// backend/common/api.py: la transacción se deshizo entera y repetirla es seguro.
const COLLISION = "The operation collided with another one; retry it.";

/* Frases del servidor (en inglés) que se conocen y se muestran en castellano. */
const KNOWN: [RegExp, string][] = [
  [/^An organization with this CIF already exists\.$/, "Ya existe una organización con este CIF."],
  [/^They use \d+ \w+ and this plan allows/, "El plan elegido no cubre el uso actual de la organización."],
  [/^Choose an account manager different/, "Elige un gestor distinto del actual."],
  [/^There is already a pending transfer\.$/, "Ya hay un traspaso pendiente."],
  [/^There is no pending transfer\.$/, "No hay ningún traspaso pendiente."],
  [/^This person is Estiba staff/, "Esta persona es del equipo de Estiba: su acceso no se gestiona aquí."],
  [/^The person has no two-step verification enabled\.$/, "No tiene la verificación en dos pasos activa."],
  [/^The person is blocked\.$/, "La persona ya está bloqueada."],
  [/^The person is not blocked\.$/, "La persona no está bloqueada."],
  [/^This person has no account in the user pool\.$/, "Esta persona no tiene cuenta en Cognito."],
  [/^This invoice has no automatic retries left\.$/, "Esta factura ya no tiene reintentos automáticos."],
  [/^The support session is over\.$/, "La sesión de soporte ha terminado."],
  [/^The billing details changed meanwhile/, "Otra persona ha cambiado estos datos mientras tanto. Recárgalos y vuelve a intentarlo."],
];

const BY_STATUS: Record<number, string> = {
  0: "No hay conexión con la API.",
  401: "Tu sesión ha caducado. Vuelve a entrar.",
  403: "No tienes permiso para hacer esto con tu rol.",
  404: "No existe o ya no está disponible.",
  409: "Ha cambiado mientras tanto. Recarga y vuelve a intentarlo.",
  501: "No se ha cobrado nada: todavía no hay pasarela de pagos.",
  503: "Cognito no ha respondido y no se ha cambiado nada. Inténtalo más tarde.",
};

const known = (text: string) => KNOWN.find(([re]) => re.test(text))?.[1];

export class ApiError extends Error {
  status: number;
  /* Mensaje en castellano. */
  detail: string;
  /* El texto original del servidor, para distinguir un 409 de otro. */
  serverDetail: string;
  /* Errores por campo, tal como los manda el servidor (snake_case, en inglés). */
  fields: Record<string, string[]>;

  constructor(status: number, serverDetail = "", fields: Record<string, string[]> = {}) {
    const first = Object.values(fields)[0]?.[0] ?? "";
    const text = serverDetail || first;
    const detail =
      known(text) ??
      (status === 400 && text
        ? text
        : (BY_STATUS[status] ?? "El servidor ha fallado. Inténtalo más tarde."));
    super(detail);
    this.name = "ApiError";
    this.status = status;
    this.detail = detail;
    this.serverDetail = serverDetail;
    this.fields = fields;
  }
}

/* Errores de campo del servidor traducidos a los del formulario (`map`: servidor -> formulario).
   Null si ninguno casa: así el consumer vuelve a lanzar el error y se muestra su aviso. */
export function fieldErrors<K extends string>(
  error: unknown,
  map: Record<string, K>,
): Partial<Record<K, string>> | null {
  if (!(error instanceof ApiError)) return null;
  const out: Partial<Record<K, string>> = {};
  for (const [name, messages] of Object.entries(error.fields)) {
    const target = map[name];
    if (target && messages[0]) out[target] = known(messages[0]) ?? messages[0];
  }
  return Object.keys(out).length ? out : null;
}

interface Options {
  method?: string;
  body?: unknown;
  query?: Record<string, string | number | undefined>;
  /* false si la petición tiene efectos fuera de la transacción (Cognito): no se repite sola. */
  retry?: boolean;
}

/* Cuerpo de error del servidor: `detail` o campos (o, a veces, una lista de mensajes). */
async function readBody(res: Response) {
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    // Sin JSON (un 502 de nginx, por ejemplo): vale el aviso por código.
  }
  if (Array.isArray(body)) return { detail: String(body[0] ?? ""), fields: {} };
  const { detail, ...rest } = (body ?? {}) as Record<string, unknown>;
  const fields = Object.fromEntries(
    Object.entries(rest).map(([k, v]) => [k, [v].flat().map(String)]),
  );
  return { detail: typeof detail === "string" ? detail : "", fields };
}

/* Los errores de session.ts (su guard de bucle) se muestran como sesión caducada, no como un 500. */
const sessionFailed = () => new ApiError(401);

async function send(path: string, { method = "GET", body, query = {}, retry = true }: Options) {
  const token = await getAccessToken().catch(() => {
    throw sessionFailed();
  });
  const qs = new URLSearchParams(
    Object.entries(query).flatMap(([k, v]) => (v === undefined ? [] : [[k, String(v)]])),
  ).toString();
  const init: RequestInit = {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { "Content-Type": "application/json" }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  };
  for (let attempt = 0; ; attempt++) {
    let res: Response;
    try {
      res = await fetch(`${BASE}/${path}${qs && `?${qs}`}`, init);
    } catch {
      throw new ApiError(0);
    }
    if (res.ok) return res;
    // 409 de interbloqueo: se reintenta una vez. Cualquier otro 409 es del negocio.
    const { detail, fields } = await readBody(res);
    if (retry && res.status === 409 && attempt === 0 && detail === COLLISION) continue;
    // Solo el 401 cierra la sesión: un 503 es de Cognito y no invalida el token.
    if (res.status === 401) {
      try {
        onUnauthorized();
      } catch {
        throw sessionFailed();
      }
    }
    throw new ApiError(res.status, detail, fields);
  }
}

export async function api<T = unknown>(path: string, options: Options = {}): Promise<T> {
  const res = await send(path, options);
  return (res.status === 204 ? null : await res.json()) as T;
}

/* Todas las páginas de una lista, de 200 en 200 (el máximo del servidor). */
export async function apiAll<T>(path: string, query: Options["query"] = {}): Promise<T[]> {
  const all: T[] = [];
  for (;;) {
    const page = await api<{ count: number; results: T[] }>(path, {
      query: { ...query, limit: PAGE, offset: all.length },
    });
    all.push(...page.results);
    if (!page.results.length || all.length >= page.count) return all;
  }
}

export async function apiBlob(path: string, options: Options = {}): Promise<Blob> {
  return (await send(path, options)).blob();
}
