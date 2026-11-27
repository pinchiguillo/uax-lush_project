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
    const collision = () => json({ detail: "The operation collided with another one; retry it." }, 409);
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
    const { http, fetch } = setup(json({ detail: "The settings changed since they were loaded." }, 409));
    await expect(http.request("PATCH", "/x/", {})).rejects.toThrow("Los datos han cambiado. Recarga antes de guardar.");
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it("protected_409_message", async () => {
    const { http } = setup(json({ detail: "The row is still used by other data." }, 409));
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

  it("lists_all_pages_and_stops_with_until", async () => {
    const { http, fetch } = setup(
      json({ count: 3, results: [{ id: 1 }, { id: 2 }] }),
      json({ count: 3, results: [{ id: 3 }] }),
    );
    expect(await http.list("/x/")).toEqual([{ id: 1 }, { id: 2 }, { id: 3 }]);
    expect(sent(fetch)[0]).toBe("http://api/x/?limit=200&offset=0");
    expect(sent(fetch, 1)[0]).toBe("http://api/x/?limit=200&offset=2");

    const early = setup(json({ count: 400, results: [{ id: 1 }, { id: 2 }] }));
    const rows = await early.http.list<{ id: number }>("/x/?a=1", { until: (r) => r.id === 2 });
    expect(rows).toHaveLength(2);
    expect(early.fetch).toHaveBeenCalledTimes(1);
    expect(sent(early.fetch)[0]).toBe("http://api/x/?a=1&limit=200&offset=0");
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
