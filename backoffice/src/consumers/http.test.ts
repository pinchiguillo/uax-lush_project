import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { api, apiAll, apiBlob, ApiError, fieldErrors } from "./http";
import { getAccessToken, onUnauthorized } from "./session";

vi.mock("./session", () => ({
  getAccessToken: vi.fn(async () => "id-token"),
  onUnauthorized: vi.fn(),
  logout: vi.fn(),
}));

const json = (status: number, body?: unknown) =>
  new Response(body === undefined ? null : JSON.stringify(body), { status });

const fetchMock = vi.fn<typeof fetch>();
const call = (n = 0) => fetchMock.mock.calls[n] as [string, RequestInit];

beforeEach(() => vi.stubGlobal("fetch", fetchMock));
afterEach(() => {
  fetchMock.mockReset();
  vi.mocked(onUnauthorized).mockClear();
  vi.unstubAllGlobals();
});

describe("api", () => {
  it("manda el Bearer, el JSON y la query contra /api/backoffice", async () => {
    fetchMock.mockResolvedValue(json(200, { ok: true }));
    const out = await api("organizations/abc/plan", {
      method: "POST",
      body: { plan: "BASIC" },
      query: { q: "a b", nada: undefined },
    });
    expect(out).toEqual({ ok: true });
    const [url, init] = call();
    expect(url).toBe("http://localhost:8100/api/backoffice/organizations/abc/plan?q=a+b");
    expect(init.method).toBe("POST");
    expect(init.body).toBe('{"plan":"BASIC"}');
    expect(init.headers).toMatchObject({
      Authorization: "Bearer id-token",
      "Content-Type": "application/json",
    });
    expect(getAccessToken).toHaveBeenCalled();
  });

  it("un 204 devuelve null", async () => {
    fetchMock.mockResolvedValue(json(204));
    expect(await api("organizations/abc/owner-transfer", { method: "DELETE" })).toBeNull();
  });

  it("un fallo de red es un ApiError de estado 0", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(api("me")).rejects.toMatchObject({
      status: 0,
      detail: "No hay conexión con la API.",
    });
  });

  it.each([
    [403, "No tienes permiso para hacer esto con tu rol."],
    [404, "No existe o ya no está disponible."],
    [409, "Ha cambiado mientras tanto. Recarga y vuelve a intentarlo."],
    [501, "No se ha cobrado nada: todavía no hay pasarela de pagos."],
    [503, "Cognito no ha respondido y no se ha cambiado nada. Inténtalo más tarde."],
    [500, "El servidor ha fallado. Inténtalo más tarde."],
  ])("un %i sale con su aviso en castellano", async (status, message) => {
    fetchMock.mockResolvedValue(json(status, { detail: "English text" }));
    const error = await api("me").catch((e) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status, detail: message, message });
  });

  it("un 400 lleva el detail, o el primer mensaje de campo, y guarda los campos", async () => {
    fetchMock.mockResolvedValueOnce(json(400, { detail: "Algo raro." }));
    await expect(api("me")).rejects.toMatchObject({ detail: "Algo raro.", fields: {} });
    fetchMock.mockResolvedValueOnce(json(400, { reason: ["This field is required."] }));
    await expect(api("me")).rejects.toMatchObject({
      detail: "This field is required.",
      fields: { reason: ["This field is required."] },
    });
  });

  it("traduce los mensajes conocidos del servidor", async () => {
    const cases: [number, string, string][] = [
      [409, "There is already a pending transfer.", "Ya hay un traspaso pendiente."],
      [409, "There is no pending transfer.", "No hay ningún traspaso pendiente."],
      [409, "This person is Estiba staff; their access is not managed here.", "Esta persona es del equipo de Estiba: su acceso no se gestiona aquí."],
      [409, "The person has no two-step verification enabled.", "No tiene la verificación en dos pasos activa."],
      [409, "The person is blocked.", "La persona ya está bloqueada."],
      [409, "The person is not blocked.", "La persona no está bloqueada."],
      [409, "This person has no account in the user pool.", "Esta persona no tiene cuenta en Cognito."],
      [409, "This invoice has no automatic retries left.", "Esta factura ya no tiene reintentos automáticos."],
      [400, "They use 5 people and this plan allows 1.", "El plan elegido no cubre el uso actual de la organización."],
      [400, "Choose an account manager different from the current one.", "Elige un gestor distinto del actual."],
      [403, "The support session is over.", "La sesión de soporte ha terminado."],
      [409, "The billing details changed meanwhile; reload them and try again.", "Otra persona ha cambiado estos datos mientras tanto. Recárgalos y vuelve a intentarlo."],
    ];
    for (const [status, detail, expected] of cases) {
      fetchMock.mockResolvedValueOnce(json(status, { detail }));
      await expect(api("x")).rejects.toMatchObject({ detail: expected });
    }
  });

  it("un 401 llama a onUnauthorized; si este lanza (guard de bucle), sale como sesión caducada", async () => {
    fetchMock.mockResolvedValue(json(401, { detail: "no" }));
    await expect(api("me")).rejects.toMatchObject({ status: 401 });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);

    vi.mocked(onUnauthorized).mockImplementationOnce(() => {
      throw new Error("No se ha podido validar la sesión");
    });
    await expect(api("me")).rejects.toMatchObject({
      status: 401,
      detail: "Tu sesión ha caducado. Vuelve a entrar.",
    });
  });

  it("si getAccessToken falla, es un ApiError 401 y no se llama a la API", async () => {
    vi.mocked(getAccessToken).mockRejectedValueOnce(new Error("No se ha podido validar la sesión"));
    await expect(api("me")).rejects.toMatchObject({ status: 401 });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("con retry: false no repite el 409 de interbloqueo y guarda el texto del servidor", async () => {
    const detail = "The operation collided with another one; retry it.";
    fetchMock.mockResolvedValue(json(409, { detail }));
    await expect(api("people/x/reset-mfa", { method: "POST", retry: false })).rejects.toMatchObject({
      status: 409,
      serverDetail: detail,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("un 503 no cierra la sesión", async () => {
    fetchMock.mockResolvedValue(json(503, { detail: "The identity service is unavailable." }));
    await expect(api("people/x/block", { method: "POST" })).rejects.toMatchObject({ status: 503 });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("reintenta una vez el 409 de interbloqueo", async () => {
    const collision = { detail: "The operation collided with another one; retry it." };
    fetchMock.mockResolvedValueOnce(json(409, collision)).mockResolvedValueOnce(json(200, { ok: 1 }));
    expect(await api("organizations", { method: "POST", body: {} })).toEqual({ ok: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockReset();
    fetchMock.mockResolvedValue(json(409, collision));
    await expect(api("organizations", { method: "POST", body: {} })).rejects.toMatchObject({ status: 409 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("no reintenta un 409 de negocio", async () => {
    fetchMock.mockResolvedValue(json(409, { detail: "The person is blocked." }));
    await expect(api("people/x/block", { method: "POST" })).rejects.toMatchObject({ status: 409 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("apiAll", () => {
  it("recorre las páginas de 200 en 200 por offset", async () => {
    const row = (n: number) => ({ n });
    fetchMock
      .mockResolvedValueOnce(json(200, { count: 450, results: Array.from({ length: 200 }, (_, i) => row(i)) }))
      .mockResolvedValueOnce(json(200, { count: 450, results: Array.from({ length: 200 }, (_, i) => row(200 + i)) }))
      .mockResolvedValueOnce(json(200, { count: 450, results: Array.from({ length: 50 }, (_, i) => row(400 + i)) }));
    const all = await apiAll<{ n: number }>("invoices", { status: "FAILED" });
    expect(all).toHaveLength(450);
    expect(all[449]).toEqual({ n: 449 });
    expect(call(0)[0]).toContain("status=FAILED&limit=200&offset=0");
    expect(call(1)[0]).toContain("offset=200");
    expect(call(2)[0]).toContain("offset=400");
  });

  it("para con una lista vacía", async () => {
    fetchMock.mockResolvedValue(json(200, { count: 0, results: [] }));
    expect(await apiAll("invoices")).toEqual([]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("apiBlob", () => {
  it("devuelve el cuerpo como Blob", async () => {
    fetchMock.mockResolvedValue(new Response("[]", { status: 200 }));
    const blob = await apiBlob("organizations/abc/export", { method: "POST" });
    expect(await blob.text()).toBe("[]");
  });
});

describe("fieldErrors", () => {
  const map = { account_manager: "owner", admin_email: "adminEmail", cif: "cif" } as const;

  it("traduce los campos del servidor a los del formulario y los mensajes conocidos", () => {
    const error = new ApiError(400, "", {
      cif: ["An organization with this CIF already exists."],
      admin_email: ["Enter a valid email address."],
      otro: ["ignorado"],
    });
    expect(fieldErrors(error, map)).toEqual({
      cif: "Ya existe una organización con este CIF.",
      adminEmail: "Enter a valid email address.",
    });
  });

  it("devuelve null si ningún campo casa o el error no es de la API", () => {
    expect(fieldErrors(new ApiError(400, "", { otro: ["x"] }), map)).toBeNull();
    expect(fieldErrors(new ApiError(403), map)).toBeNull();
    expect(fieldErrors(new Error("x"), map)).toBeNull();
  });
});
