import { afterEach, describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { Shell } from "../ui";
import { warehouseConsumer, resolveWarehouse, selectTransferLines, selectFloorPlan, selectRackElevation } from "./warehouse";
import { OperationForm } from "../components/OperationForm";
import { Reports } from "../pages/Reports";
import { Permissions } from "../pages/Permissions";
import { Shipments } from "../pages/Shipments";
import { Transfer } from "../pages/Transfer";
import { WarehouseMap } from "../pages/Map";

const initial = structuredClone(warehouseConsumer.getSnapshot());
afterEach(async () => { await warehouseConsumer.mutate((draft) => Object.assign(draft, structuredClone(initial))); });
const render = (element: React.ReactNode, route = "/") => renderToString(<MemoryRouter initialEntries={[route]}>{element}</MemoryRouter>);

describe("frontend consumer boundary", () => {
  it("resolves active URL warehouses and empty catalogs without magic fallbacks", () => {
    const warehouses = initial.warehouses.map((warehouse, index) => ({ ...warehouse, code: `TEST-${index}`, active: index > 0 }));
    expect(resolveWarehouse(warehouses, "TEST-2")).toBe("TEST-2");
    expect(resolveWarehouse(warehouses, "TEST-0")).toBe("TEST-1");
    expect(resolveWarehouse(warehouses, "all")).toBe("TEST-1");
    expect(resolveWarehouse([], "missing")).toBe("");
  });

  it("recalculates destination stock and minimum for any warehouse, including missing stock", () => {
    const state = structuredClone(initial);
    const line = state.transferSeed[0];
    const destination = state.warehouses.at(-1)!.code;
    const stock = state.items.find((item) => item.warehouse === destination && item.sku === line.sku)!;
    stock.disp = 321;
    stock.min = 987;
    stock.loc = "CUSTOM-LOCATION";
    expect(selectTransferLines(state, [line], state.warehouses[0].code, destination)[0]).toMatchObject({ destStock: 321, destMin: 987, dest: "CUSTOM-LOCATION" });
    state.items = state.items.filter((item) => item !== stock);
    expect(selectTransferLines(state, [line], state.warehouses[0].code, destination)[0]).toMatchObject({ destStock: 0, destMin: 0, dest: "" });
  });

  it("rejects a transfer with an invalid pickup date", async () => {
    const [origin, destWh] = initial.warehouses.map((w) => w.code);
    await expect(warehouseConsumer.createTransferOrder({
      originWh: origin, destWh, pickupDate: "mañana", carrier: "", dock: "", vehicleType: "", instructions: "", lines: [],
    })).rejects.toThrow("fecha de recogida");
  });

  it("uses warehouse geometry and the selected aisle, without inventing a floor plan", () => {
    const state = structuredClone(initial);
    const warehouse = state.warehouses[0].code;
    Object.assign(state.floorConfigByWarehouse[warehouse], { aislesCount: 2, racksPerAisle: 1, storageLevel: "Z", pickingPrefix: "CUSTOM", pickingRows: 1, pickingCols: 1 });
    expect(selectFloorPlan(state, warehouse)?.aisles[1].locations).toEqual(["02-01-Z"]);
    expect(selectFloorPlan(state, warehouse)?.picking[0].locations).toEqual(["CUSTOM-01-01"]);
    expect(selectRackElevation(state, warehouse, "07-01-Z")[0].modules[0].code).toMatch(/^07-/);
    expect(selectFloorPlan(state, "unknown")).toBeNull();
  });

  it("renders configured rack levels and recalculates occupied modules from stock", async () => {
    const warehouse = initial.warehouses[0].code;
    await warehouseConsumer.mutate((draft) => {
      Object.assign(draft.floorConfigByWarehouse[warehouse], { aislesCount: 1, racksPerAisle: 2, storageLevel: "Z" });
      draft.items = [{ ...draft.items[0], warehouse, loc: "01-01-A", disp: 0, res: 5 }];
    });
    const route = `/map?warehouse=${warehouse}`;
    const occupied = render(<WarehouseMap />, route);
    expect(occupied).toContain('data-location="01-01-Z"');
    expect(occupied).not.toContain('data-location="01-01-C"');
    expect(occupied).toContain('aria-label="Ubicación 01-01-Z, con stock"');
    expect(occupied).toContain('aria-label="Ubicación 01-02-Z, vacía"');
    expect(occupied.replaceAll("<!-- -->", "")).toContain("1/2 módulos con stock");
    await warehouseConsumer.mutate((draft) => { draft.items[0].res = 0; });
    expect(render(<WarehouseMap />, route).replaceAll("<!-- -->", "")).toContain("0/2 módulos con stock");
    await warehouseConsumer.mutate((draft) => { delete draft.floorConfigByWarehouse[warehouse]; });
    expect(render(<WarehouseMap />, route)).toContain("Este almacén aún no tiene plano configurado.");
  });

  it("updates report metrics and recommendations after a consumer publication", async () => {
    await warehouseConsumer.mutate((draft) => {
      draft.reportRecommendations = [{ id: "new", title: "Recomendación actualizada", detail: "Desde el consumer" }];
      draft.defaultReportMetrics.serviceLevelNote = "Objetivo actualizado";
      draft.warehouseBenchmarks = {};
    });
    const html = render(<Reports />);
    expect(html).toContain("Recomendación actualizada");
    expect(html).toContain("Objetivo actualizado");
    expect(html).toContain("—");
    expect(html).not.toContain("40 min");
  });

  it("builds permission columns and operation defaults from a changed catalog", async () => {
    await warehouseConsumer.mutate((draft) => {
      draft.warehouses = [{ ...draft.warehouses[0], code: "CUSTOM-WH" }];
      draft.items = [{ ...draft.items[0], warehouse: "CUSTOM-WH", sku: "CUSTOM-SKU" }];
      draft.floorConfigByWarehouse = { "CUSTOM-WH": { ...initial.floorConfigByWarehouse[initial.warehouses[0].code], inboundDocks: ["CUSTOM-DOCK"] } };
      draft.carriers = ["CUSTOM-CARRIER"];
    });
    expect(render(<Permissions />)).toContain("CUSTOM-WH");
    const form = render(<OperationForm kind="receipt" scope="all" onClose={() => {}} />);
    for (const value of ["CUSTOM-WH", "CUSTOM-SKU", "CUSTOM-DOCK", "CUSTOM-CARRIER"]) expect(form).toContain(value);
    expect(form).not.toContain("MAD-01");
  });

  it("reads cutoff and FEFO settings on each render", async () => {
    await warehouseConsumer.mutate((draft) => { draft.settings.cutoff = "21:17"; draft.settings.fefo = false; });
    const html = render(<Shipments />);
    expect(html).toContain("corte por defecto 21:17");
    expect(html).toContain("FIFO");
  });

  it("initializes transfers from the active warehouse URL", () => {
    const code = initial.warehouses.at(-1)!.code;
    const html = render(<Transfer />, `/transfers/new?warehouse=${code}`);
    expect(html).toContain(`value="${code}" selected=""`);
  });

  it("renders empty catalogs without showing another customer's default data", async () => {
    await warehouseConsumer.mutate((draft) => { draft.warehouses = []; draft.items = []; draft.floorConfigByWarehouse = {}; draft.carriers = []; draft.vehicleTypes = []; draft.transferSeed = []; draft.transfersList = []; });
    expect(render(<WarehouseMap />)).toContain("Elige un almacén");
    expect(render(<Transfer />)).not.toContain("MAD-01");
    const html = render(<Shell onLogout={() => {}} user={{ name: "", email: "", role: "", shortRole: "" }} organizationName="" organizations={[]} warehouseCodes={[]}>Contenido</Shell>);
    expect(html).not.toMatch(/Lucía|Irene|Norvia|MAD-01/);
  });
});
