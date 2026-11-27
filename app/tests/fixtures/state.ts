import { emptyState, type WarehouseState } from "../../src/consumers/warehouse";
import { lotDaysLeft } from "../../src/consumers/backend";
import type { StockStatus } from "../../src/types";
import * as seed from "./index";

const dataState = (): WarehouseState => ({
  ...emptyState(),
  items: seed.warehouses.flatMap((w, index) =>
    seed.items.map((i) => {
      const disp = index === 0 ? i.disp : i.o[index - 1];
      const res = index === 0 ? i.res : 0;
      const st: StockStatus =
        index === 0
          ? i.st
          : disp === 0
            ? "out"
            : disp < i.min
              ? "low"
              : "ok";
      return {
        ...i,
        id: `p-${i.sku}`,
        warehouse: w.code,
        disp,
        res,
        st,
      };
    }),
  ),
  warehouses: seed.warehouses.map((w) => ({
    ...w,
    id: `w-${w.code}`,
    active: w.active ?? true,
  })),
  movements: seed.movements.map((m) => ({
    ...m,
    date: seed.relativeIsoDate(m.date.includes("1 oct") ? -2 : -1),
  })),
  lots: seed.lots.map((l) => {
    const daysLeft = lotDaysLeft(l.expiryDate);
    return {
      ...l,
      id: `l-${l.lot}`,
      daysLeft,
      status: (l.status === "blocked" || daysLeft < 0
        ? "blocked"
        : daysLeft <= 7
          ? "urgent"
          : daysLeft <= 30
            ? "warning"
            : "ok") as typeof l.status,
    };
  }),
  shipmentLines: structuredClone(seed.initialShipmentLines),
  receipts: seed.receipts.map((r) => ({
    ...r,
    id: `r-${r.code}`,
    lines: r.lines.map((l) => ({ ...l })),
  })),
  shipments: seed.shipments.map((s) => ({ ...s, id: `s-${s.code}` })),
  cycleCounts: seed.cycleCounts.map((c) => ({
    ...c,
    id: `c-${c.code}`,
    discrepancies: c.discrepancies.map((d, i) => ({ ...d, id: `c-${c.code}-${i}` })),
  })),
  people: seed.initialPeople.map((p) => ({ ...p, id: `m-${p.name}`, wh: [...p.wh] })),
  settings: { ...emptyState().settings, ...structuredClone(seed.initialGeneralSettings) },
  legalProfile: structuredClone(seed.initialLegalProfile),
  abcBreakdown: structuredClone(seed.abcBreakdown),
  shrinkageReasons: structuredClone(seed.shrinkageReasons),
  defaultReportMetrics: { ...emptyState().defaultReportMetrics, ...seed.defaultReportMetrics },
  reportRotationByPeriod: { ...seed.reportRotationByPeriod } as Record<number, string>,
  warehouseBenchmarks: structuredClone(seed.warehouseBenchmarks),
  reportRecommendations: structuredClone(seed.reportRecommendations),
  planSummary: { ...seed.initialPlanSummary },
  scheduledExports: seed.initialScheduledExports.map((e) => ({ ...e })),
  floorConfigByWarehouse: structuredClone(seed.floorConfigByWarehouse),
  abcClassBySku: { ...seed.abcClassBySku },
  transferSeed: seed.transferSeed.map((l) => ({ ...l })),
  transfersList: seed.transfersList.map((t) => ({
    ...t,
    id: `t-${t.code}`,
    lines: t.lines?.map((l) => ({ ...l })),
  })),
});

export function seedState(): WarehouseState {
  const state = dataState();
  for (const lot of state.lots) {
    let item = state.items.find(
      (i) => i.sku === lot.sku && i.warehouse === lot.warehouse,
    );
    if (!item) {
      item = {
        id: `p-${lot.sku}`,
        sku: lot.sku,
        name: lot.itemName,
        cat: lot.category,
        loc: lot.location,
        warehouse: lot.warehouse,
        more: 0,
        disp: lot.qty - lot.reserved,
        res: lot.reserved,
        min: 0,
        max: lot.qty,
        st: "ok",
        o: [0, 0, 0],
        ean: "",
      };
      state.items.push(item);
    }
    item.disp = Math.max(item.disp, lot.qty - lot.reserved);
    item.res = Math.max(item.res, lot.reserved);
    if (lot.status === "blocked" && lot.qty > 0) item.st = "blocked";
  }

  // Ensure active transfers have reserved stock in the origin warehouse so they can advance.
  for (const tr of state.transfersList) {
    if (
      (tr.status === "En preparación" || tr.status === "Sin recoger") &&
      tr.lines?.length
    ) {
      for (const line of tr.lines) {
        const originItem = state.items.find(
          (i) => i.sku === line.sku && i.warehouse === tr.origin,
        );
        if (originItem) {
          originItem.res += line.qty;
        }
      }
    }
  }
  return state;
}

