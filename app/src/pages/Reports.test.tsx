import { afterEach, describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { meFixture } from "../../tests/fixtures/session";
import { api } from "../consumers/http";
import { sessionConsumer } from "../consumers/sessions";
import { warehouseConsumer } from "../consumers/warehouse";
import { Reports } from "./Reports";

// Sin DOM los efectos no se ejecutan: se capturan para lanzarlos a mano y comparar sus dependencias como React.
// shortcut: no monta el componente; si los tests ganan un entorno DOM, montarlo de verdad.
type Effect = { run: () => void; deps?: unknown[] };
const effects = vi.hoisted(() => [] as Effect[]);
vi.mock("react", async (original) => ({
  ...(await original<typeof import("react")>()),
  useEffect: (run: () => void, deps?: unknown[]) => void effects.push({ run, deps }),
}));

const load = vi.spyOn(warehouseConsumer, "loadAnalytics").mockResolvedValue();
const render = () => {
  effects.length = 0;
  renderToString(<MemoryRouter initialEntries={["/reports"]}><Reports /></MemoryRouter>);
  return [...effects];
};
const requests = (list: Effect[]) => {
  load.mockClear();
  list.forEach((effect) => effect.run());
  return load.mock.calls.length;
};
const enter = async (me: ReturnType<typeof meFixture>) => {
  const request = vi.spyOn(api, "request").mockResolvedValue(me);
  await sessionConsumer.load();
  request.mockRestore();
};

afterEach(async () => { await enter(meFixture()); });

describe("Reports", () => {
  it("vuelve a pedir el analytics al cambiar de organización y no lo pide sin ella", async () => {
    const first = render();
    expect(requests(first)).toBe(1);

    await enter({ ...meFixture(), last_organization: "agroval" });
    const second = render();
    expect(second).toHaveLength(first.length);
    // React solo vuelve a ejecutar los efectos con alguna dependencia distinta.
    const rerun = second.filter((effect, i) => !effect.deps || effect.deps.some((dep, j) => !Object.is(dep, first[i].deps?.[j])));
    expect(requests(rerun)).toBe(1);

    await enter({ ...meFixture(), memberships: [] });
    expect(sessionConsumer.getSnapshot().activeOrgId).toBe("");
    expect(requests(render())).toBe(0);
  });

  it("enseña la carga y el error de la analítica con «Reintentar»", async () => {
    const html = () => renderToString(<MemoryRouter initialEntries={["/reports"]}><Reports /></MemoryRouter>);
    await warehouseConsumer.mutate((s) => { s.analyticsLoading = true; });
    expect(html()).toContain("Cargando informes…");
    await warehouseConsumer.mutate((s) => { s.analyticsLoading = false; s.analyticsError = "Servidor caído"; });
    expect(html()).toMatch(/role="alert".*Servidor caído.*Reintentar/s);
    expect(html()).not.toContain("Cargando informes…");
    await warehouseConsumer.mutate((s) => { s.analyticsError = null; });
  });
});
