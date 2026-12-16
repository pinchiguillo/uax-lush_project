// @vitest-environment jsdom
// Manejadores de la interfaz con un DOM real: el resto de tests renderiza a texto y no puede pulsar nada.
import { act, cleanup, fireEvent, render, renderHook, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { SessionLoadError } from "./App";
import { ImageUpload } from "./components/ImageUpload";
import { warehouseConsumer } from "./consumers/warehouse";
import { Reports } from "./pages/Reports";
import { useDebouncedValue } from "./ui/components";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const choose = (file: File) => {
  const input = screen.getByLabelText("Logo") as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
  return input;
};
const png = (bytes: number) => new File([new Uint8Array(bytes)], "logo.png", { type: "image/png" });

describe("ImageUpload", () => {
  it("sube un fichero válido y deja el input libre para elegir otro", async () => {
    const onUpload = vi.fn().mockResolvedValue(undefined);
    render(<ImageUpload label="Logo" onUpload={onUpload} />);
    const input = choose(png(10));
    await waitFor(() => expect(input.disabled).toBe(false));
    expect(onUpload).toHaveBeenCalledWith(expect.objectContaining({ name: "logo.png" }));
    expect(input.value).toBe("");
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("una imagen de más de 2 MB enseña el error y no se sube", () => {
    const onUpload = vi.fn();
    render(<ImageUpload label="Logo" onUpload={onUpload} />);
    choose(png(2 * 1024 * 1024 + 1));
    expect(screen.getByRole("alert").textContent).toBe("La imagen no puede pasar de 2 MB.");
    expect(onUpload).not.toHaveBeenCalled();
  });

  it("si la subida falla enseña el mensaje y vuelve a habilitar el input", async () => {
    render(<ImageUpload label="Logo" onUpload={() => Promise.reject(Error("El servidor no responde."))} />);
    const input = choose(png(10));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toBe("El servidor no responde."));
    expect(input.disabled).toBe(false);
  });
});

describe("Reintentar", () => {
  it("el error de carga de la sesión vuelve a pedirla", () => {
    const onRetry = vi.fn();
    render(<SessionLoadError message="Sin conexión." onRetry={onRetry} />);
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(onRetry).toHaveBeenCalledTimes(1);
  });

  it("el error de los informes vuelve a pedir la analítica del mismo periodo", async () => {
    const load = vi.spyOn(warehouseConsumer, "loadAnalytics").mockResolvedValue();
    await warehouseConsumer.mutate((s) => { s.analyticsError = "Servidor caído"; });
    render(<MemoryRouter initialEntries={["/reports"]}><Reports /></MemoryRouter>);
    const first = load.mock.calls.at(-1);
    expect(first).toEqual([expect.any(Number), undefined]);
    load.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Reintentar" }));
    expect(load.mock.calls).toEqual([first]);
    await warehouseConsumer.mutate((s) => { s.analyticsError = null; });
  });
});

describe("useDebouncedValue", () => {
  it("espera el retardo antes de devolver el valor nuevo", () => {
    vi.useFakeTimers();
    try {
      const { result, rerender } = renderHook(({ q }) => useDebouncedValue(q, 150), { initialProps: { q: "a" } });
      rerender({ q: "ab" });
      expect(result.current).toBe("a");
      act(() => vi.advanceTimersByTime(150));
      expect(result.current).toBe("ab");
    } finally {
      vi.useRealTimers();
    }
  });

  it("sin retardo devuelve el valor nuevo en el mismo render", () => {
    let renders = 0;
    const { result, rerender } = renderHook(({ q }) => {
      renders += 1;
      return useDebouncedValue(q, 0);
    }, { initialProps: { q: "a" } });
    renders = 0;
    rerender({ q: "ab" });
    expect(result.current).toBe("ab");
    expect(renders).toBe(1);
  });
});
