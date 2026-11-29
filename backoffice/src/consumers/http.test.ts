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
    [404, "No existe o ya no está disponible."],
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
    fetchMock.mockResolvedValueOnce(json(400, { reason: ["Este campo es requerido."] }));
    await expect(api("me")).rejects.toMatchObject({
      detail: "Este campo es requerido.",
      fields: { reason: ["Este campo es requerido."] },
    });
  });

  it.each([
    [403, "La sesión de soporte ha terminado."],
    [409, "La persona ya está bloqueada."],
  ])("un %i de negocio sale con el texto del servidor, que ya viene en castellano", async (status, detail) => {
    fetchMock.mockResolvedValueOnce(json(status, { detail }));
    await expect(api("x")).rejects.toMatchObject({ status, detail });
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
    const detail = "La operación ha chocado con otra; vuelve a intentarla.";
    fetchMock.mockResolvedValue(json(409, { detail }));
    await expect(api("people/x/reset-mfa", { method: "POST", retry: false })).rejects.toMatchObject({
      status: 409,
      serverDetail: detail,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("un 503 no cierra la sesión", async () => {
    fetchMock.mockResolvedValue(json(503, { detail: "El servicio de identidades no está disponible." }));
    await expect(api("people/x/block", { method: "POST" })).rejects.toMatchObject({ status: 503 });
    expect(onUnauthorized).not.toHaveBeenCalled();
  });

  it("reintenta una vez el 409 de interbloqueo", async () => {
    const collision = { detail: "La operación ha chocado con otra; vuelve a intentarla." };
    fetchMock.mockResolvedValueOnce(json(409, collision)).mockResolvedValueOnce(json(200, { ok: 1 }));
    expect(await api("organizations", { method: "POST", body: {} })).toEqual({ ok: 1 });
    expect(fetchMock).toHaveBeenCalledTimes(2);

    fetchMock.mockReset();
    fetchMock.mockResolvedValue(json(409, collision));
    await expect(api("organizations", { method: "POST", body: {} })).rejects.toMatchObject({ status: 409 });
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("no reintenta un 409 de negocio", async () => {
    fetchMock.mockResolvedValue(json(409, { detail: "La persona ya está bloqueada." }));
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

  it("traduce los campos del servidor a los del formulario (el mensaje se muestra tal cual)", () => {
    const error = new ApiError(400, "", {
      cif: ["Ya existe una organización con este CIF."],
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
