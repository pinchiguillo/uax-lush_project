import { describe, expect, it, vi } from "vitest";
import { ApiError, createHttp, toFieldErrors } from "./http";

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

function setup(...responses: (Response | Error)[]) {
  const queue = [...responses];
  const fetch = vi.fn(async () => {
    const next = queue.shift()!;
    if (next instanceof Error) throw next;
    return next;
  });
  const onUnauthorized = vi.fn();
  const http = createHttp({
    baseUrl: "http://api",
    getToken: async () => "tok",
    headers: () => ({ "X-Organization": "org-1" }),
    onUnauthorized,
    fetch: fetch as unknown as typeof globalThis.fetch,
  });
  return { http, fetch, onUnauthorized };
}

const sent = (fetch: ReturnType<typeof vi.fn>, i = 0) => fetch.mock.calls[i] as unknown as [string, RequestInit];

describe("http", () => {
  it("sends_bearer_and_org_header", async () => {
    const { http, fetch } = setup(json({ ok: true }));
    await http.request("POST", "/x/", { a: 1 });
    const [url, init] = sent(fetch);
    const headers = init.headers as Record<string, string>;
    expect(url).toBe("http://api/x/");
    expect(headers.Authorization).toBe("Bearer tok");
    expect(headers["X-Organization"]).toBe("org-1");
    expect(init.body).toBe('{"a":1}');
  });

  it("401_calls_onUnauthorized_once", async () => {
    const { http, onUnauthorized } = setup(json({}, 401));
    await expect(http.request("GET", "/x/")).rejects.toThrow("Tu sesión ha caducado.");
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
  });

  it("401_with_fresh_token_rejects_with_ApiError_without_retry", async () => {
    const { http, fetch, onUnauthorized } = setup(json({}, 401));
    onUnauthorized.mockImplementation(() => { throw new Error("No se ha podido validar la sesión"); });
    const error = await http.request("GET", "/x/").catch((e: unknown) => e);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({ status: 401, message: "No se ha podido validar la sesión" });
    expect(onUnauthorized).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("retries_collision_409_three_times", async () => {
    vi.useFakeTimers();
    const collision = () => json({ detail: "La operación ha chocado con otra; vuelve a intentarla." }, 409);
    const { http, fetch } = setup(collision(), collision(), json({ ok: 1 }));
    const result = http.request("GET", "/x/");
    await vi.runAllTimersAsync();
    expect(await result).toEqual({ ok: 1 });
    expect(fetch).toHaveBeenCalledTimes(3);

    const all = setup(collision(), collision(), collision(), collision());
    const failing = expect(all.http.request("GET", "/x/")).rejects.toThrow(ApiError);
    await vi.runAllTimersAsync();
    await failing;
    expect(all.fetch).toHaveBeenCalledTimes(3);
    vi.useRealTimers();
  });

  it("settings_409_not_retried", async () => {
    const { http, fetch } = setup(json({ detail: "Los ajustes han cambiado desde que se cargaron." }, 409));
    await expect(http.request("PATCH", "/x/", {})).rejects.toThrow("Los datos han cambiado. Recarga antes de guardar.");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("protected_409_message", async () => {
    const { http } = setup(json({ detail: "Otros datos todavía usan esta fila." }, 409));
    await expect(http.request("DELETE", "/x/")).rejects.toThrow("No se puede borrar: otros datos lo usan.");
  });

  it("maps_nested_line_errors", async () => {
    expect(toFieldErrors({ lines: [{}, { x: ["mal"] }], name: ["falta"] })).toEqual({ "lines.1.x": "mal", name: "falta" });
    const { http } = setup(json({ name: ["falta"] }, 400));
    const error = (await http.request("POST", "/x/", {}).catch((e: unknown) => e)) as ApiError;
    expect(error.message).toBe("falta");
    expect(error.fields).toEqual({ name: "falta" });
  });

  it("403_and_404_messages", async () => {
    const a = setup(json({}, 403), json({}, 404));
    await expect(a.http.request("GET", "/x/")).rejects.toThrow("No tienes permiso para esta acción.");
    await expect(a.http.request("GET", "/x/")).rejects.toThrow("No existe o no pertenece a esta organización.");
  });

  it("lists_all_pages_in_order_asking_the_rest_in_parallel", async () => {
    // El servidor da 2 filas por página: el paso es el que devuelve, no el pedido.
    const page = (ids: number[]) => json({ count: 11, results: ids.map((id) => ({ id })) });
    const { http, fetch } = setup(page([1, 2]), page([3, 4]), page([5, 6]), page([7, 8]), page([9, 10]), page([11]));
    expect((await http.list<{ id: number }>("/x/?a=1")).map((r) => r.id)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
    expect(fetch.mock.calls.map((call) => (call as unknown as [string])[0])).toEqual(
      [0, 2, 4, 6, 8, 10].map((offset) => `http://api/x/?a=1&limit=200&offset=${offset}`),
    );

    const empty = setup(json({ count: 5, results: [] }));
    expect(await empty.http.list("/x/")).toEqual([]);
    expect(empty.fetch).toHaveBeenCalledTimes(1);
    expect(sent(empty.fetch)[0]).toBe("http://api/x/?limit=200&offset=0");
  });

  it("asks_at_most_four_pages_at_a_time", async () => {
    let inFlight = 0, peak = 0;
    const fetch = vi.fn(async (url: string) => {
      inFlight++;
      peak = Math.max(peak, inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      const offset = Number(new URL(url).searchParams.get("offset"));
      return json({ count: 20, results: [{ id: offset }] });
    });
    const http = createHttp({ baseUrl: "http://api", getToken: async () => "tok", onUnauthorized: vi.fn(), fetch: fetch as unknown as typeof globalThis.fetch });
    expect(await http.list("/x/")).toHaveLength(20);
    expect(peak).toBe(4);
  });

  it("upload_sends_formdata_file", async () => {
    const { http, fetch } = setup(json({ ok: 1 }));
    await http.upload("/img/", new Blob(["a"]));
    const [, init] = sent(fetch);
    expect(init.method).toBe("PUT");
    expect((init.body as FormData).get("file")).toBeInstanceOf(Blob);
    expect((init.headers as Record<string, string>)["Content-Type"]).toBeUndefined();
  });

  it("503_does_not_logout", async () => {
    const { http, onUnauthorized } = setup(json({}, 503), new TypeError("fail"));
    await expect(http.request("GET", "/x/")).rejects.toThrow("No se pudo conectar con el servidor.");
    await expect(http.request("GET", "/x/")).rejects.toThrow("No se pudo conectar con el servidor.");
    expect(onUnauthorized).not.toHaveBeenCalled();
  });
});

describe("api baseUrl", () => {
  it("cae a la URL por defecto si VITE_API_URL llega vacía", async () => {
    vi.stubEnv("VITE_API_URL", "");
    vi.resetModules();
    const fetch = vi.fn(async () => json({}));
    vi.stubGlobal("fetch", fetch);
    vi.doMock("./session", () => ({ getAccessToken: async () => "t", onUnauthorized: () => {} }));
    const { api } = await import("./http");
    await api.request("GET", "/x").catch(() => {});
    expect((fetch.mock.calls[0] as unknown as [string])[0]).toBe("http://localhost:8100/x");
    vi.unstubAllEnvs();
    vi.unstubAllGlobals();
    vi.doUnmock("./session");
  });
});
