import { useSyncExternalStore } from "react";
import * as seed from "./fixtures";
import type { InventoryItem, MovementRecord, StockStatus } from "../types";

export const normalizeSearch = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();
export { abcBreakdown, shrinkageReasons } from "./fixtures";
const key = "estiba-warehouse-v1";
export function lotDaysLeft(expiryDate: string, now = new Date()) {
  const months = [
    "ene",
    "feb",
    "mar",
    "abr",
    "may",
    "jun",
    "jul",
    "ago",
    "sep",
    "oct",
    "nov",
    "dic",
  ];
  const [day, month, year] = expiryDate.split(" ");
  const expiry = /^\d{4}-/.test(expiryDate)
    ? new Date(`${expiryDate.slice(0, 10)}T00:00:00`)
    : new Date(Number(year), months.indexOf(month), Number(day));
  const today = new Date(now);
  today.setHours(0, 0, 0, 0);
  return Math.round((expiry.getTime() - today.getTime()) / 86400000);
}
const initial = () => ({
  items: seed.warehouses.flatMap((w, index) =>
    seed.items.map((i) => ({
      ...i,
      warehouse: w.code,
      disp: index === 0 ? i.disp : i.o[index - 1],
      res: index === 0 ? i.res : 0,
    })),
  ),
  warehouses: seed.warehouses,
  movements: seed.movements.map((m) => ({
    ...m,
    date: m.date.includes("1 oct") ? "2026-10-01" : "2026-10-02",
  })),
  lots: seed.lots.map((l) => {
    const daysLeft = lotDaysLeft(l.expiryDate);
    return {
      ...l,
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
  shipmentLines: Object.fromEntries(
    seed.shipments.map((s) => [s.code, [{ sku: "CJ-6040-DC", qty: s.units }]]),
  ),
  receipts: seed.receipts,
  shipments: seed.shipments,
  cycleCounts: seed.cycleCounts,
  people: seed.initialPeople,
  settings: {
    name: "Norvia Distribución",
    legalName: "Norvia Distribución, S.L.",
    taxId: "B86412530",
    address: "Av. de la Industria 14, 28823 Coslada (Madrid)",
    cutoff: "13:00",
    picking: "FEFO",
  },
  blockedLocations: [] as string[],
  transfersList: seed.transfersList,
  updatedAt: new Date().toISOString(),
});
export type WarehouseState = ReturnType<typeof initial>;
function seedState() {
  const state = initial();
  for (const lot of state.lots) {
    let item = state.items.find(
      (i) => i.sku === lot.sku && i.warehouse === lot.warehouse,
    );
    if (!item) {
      item = {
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
  return state;
}
let snapshot = seedState();
try {
  const saved =
    typeof localStorage !== "undefined" && localStorage.getItem(key);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (parsed && typeof parsed === "object" && Array.isArray(parsed.items)) {
      snapshot = {
        ...snapshot,
        ...parsed,
        items: Array.isArray(parsed.items) ? parsed.items : snapshot.items,
        movements: Array.isArray(parsed.movements)
          ? parsed.movements
          : snapshot.movements,
        lots: Array.isArray(parsed.lots) ? parsed.lots : snapshot.lots,
        receipts: Array.isArray(parsed.receipts)
          ? parsed.receipts
          : snapshot.receipts,
        shipments: Array.isArray(parsed.shipments)
          ? parsed.shipments
          : snapshot.shipments,
        cycleCounts: Array.isArray(parsed.cycleCounts)
          ? parsed.cycleCounts
          : snapshot.cycleCounts,
        people: Array.isArray(parsed.people) ? parsed.people : snapshot.people,
        settings: parsed.settings
          ? { ...snapshot.settings, ...parsed.settings }
          : snapshot.settings,
        blockedLocations: Array.isArray(parsed.blockedLocations)
          ? parsed.blockedLocations
          : snapshot.blockedLocations,
        transfersList: Array.isArray(parsed.transfersList)
          ? parsed.transfersList
          : snapshot.transfersList,
        shipmentLines: parsed.shipmentLines
          ? { ...snapshot.shipmentLines, ...parsed.shipmentLines }
          : snapshot.shipmentLines,
      };
    }
  }
} catch {
  /* An unreadable cache does not prevent startup. */
}
function refreshExpiry(state: WarehouseState) {
  for (const lot of state.lots) {
    lot.daysLeft = lotDaysLeft(lot.expiryDate);
    if (lot.qty > 0 && lot.daysLeft < 0) {
      if (lot.status !== "blocked") {
        lot.status = "blocked";
        const item = state.items.find(
          (i) => i.sku === lot.sku && i.warehouse === lot.warehouse,
        );
        if (item) {
          item.st = "blocked";
          item.res -= lot.reserved;
          item.disp += lot.reserved;
        }
        lot.reserved = 0;
      } else {
        const item = state.items.find(
          (i) => i.sku === lot.sku && i.warehouse === lot.warehouse,
        );
        if (item) item.st = "blocked";
      }
    } else if (lot.status !== "blocked") {
      lot.status =
        lot.daysLeft <= 7 ? "urgent" : lot.daysLeft <= 30 ? "warning" : "ok";
    }
  }
}
refreshExpiry(snapshot);
const listeners = new Set<() => void>();
export const warehouseConsumer = {
  getSnapshot: () => snapshot,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  async mutate(change: (draft: WarehouseState) => void) {
    await Promise.resolve();
    const draft = structuredClone(snapshot);
    refreshExpiry(draft);
    change(draft);
    draft.updatedAt = new Date().toISOString();
    // Persist before publishing: failed writes must not appear successful.
    if (typeof localStorage !== "undefined")
      localStorage.setItem(key, JSON.stringify(draft));
    snapshot = draft;
    listeners.forEach((listener) => listener());
  },
};
export function useWarehouse() {
  return useSyncExternalStore(
    warehouseConsumer.subscribe,
    warehouseConsumer.getSnapshot,
    warehouseConsumer.getSnapshot,
  );
}
export function stockStatus(
  item: Pick<InventoryItem, "disp" | "min" | "st">,
): StockStatus {
  return item.st === "blocked"
    ? "blocked"
    : item.disp === 0
      ? "out"
      : item.disp < item.min
        ? "low"
        : "ok";
}
export function recordMovement(
  draft: WarehouseState,
  input: Omit<
    MovementRecord,
    "id" | "time" | "date" | "operator" | "reference"
  >,
) {
  const item = draft.items.find(
    (i) => i.sku === input.sku && i.warehouse === input.warehouse,
  );
  if (!item) throw Error("El artículo no existe en este almacén.");
  if (!Number.isInteger(input.qty) || input.qty === 0)
    throw Error("Indica una cantidad entera distinta de cero.");
  if (input.type === "Recepción" && input.qty < 0)
    throw Error("Las recepciones deben sumar unidades.");
  if (input.type === "Expedición" && input.qty > 0)
    throw Error("Las expediciones deben restar unidades.");
  if (draft.blockedLocations.includes(`${input.warehouse}:${item.loc}`))
    throw Error("La ubicación está bloqueada.");
  if (
    (input.type === "Reubicación" || input.type === "Recepción") &&
    draft.blockedLocations.includes(`${input.warehouse}:${input.destination}`)
  )
    throw Error("La ubicación de destino está bloqueada.");
  if (item.st === "blocked") throw Error("El artículo está bloqueado.");
  if (input.type === "Reubicación") {
    if (input.qty < 1 || input.qty > item.disp)
      throw Error("Stock insuficiente para reubicar.");
    if (input.origin !== item.loc || input.destination === item.loc)
      throw Error("Comprueba las ubicaciones de origen y destino.");
    if (input.qty !== item.disp)
      throw Error(
        "La reubicación debe incluir todo el stock disponible de esta ubicación.",
      );
    item.loc = input.destination;
  } else {
    if (item.disp + input.qty < 0) throw Error("Stock insuficiente.");
    item.disp += input.qty;
  }
  item.st = stockStatus(item);
  const now = new Date();
  draft.movements.unshift({
    ...input,
    id: `MV-${crypto.randomUUID().slice(0, 8)}`,
    date: now.toISOString().slice(0, 10),
    time: now.toLocaleTimeString("es-ES"),
    operator: "Usuario local",
    reference: "Operación local",
  });
}
export async function runAction(
  change: (draft: WarehouseState) => void,
  notify: (message: string) => void,
) {
  try {
    await warehouseConsumer.mutate(change);
    notify("Cambios guardados.");
    return true;
  } catch (error) {
    notify(
      error instanceof Error
        ? error.message
        : "No se pudieron guardar los cambios.",
    );
  }
}

export function inventoryValue(items: InventoryItem[]) {
  return {
    amount: items.reduce(
      (total, i) => total + (i.disp + i.res) * (i.unitCost ?? 0),
      0,
    ),
    missing: items.filter((i) => i.unitCost === undefined).length,
  };
}

export function assignLot(draft: WarehouseState, id: string) {
  const lot = draft.lots.find((l) => l.lot === id);
  if (
    !lot ||
    lot.status === "blocked" ||
    lotDaysLeft(lot.expiryDate) < 0 ||
    !lot.qty
  )
    throw Error("El lote está bloqueado, caducado o vacío.");
  const item = draft.items.find(
    (i) => i.sku === lot.sku && i.warehouse === lot.warehouse,
  );
  const needed = lot.qty - lot.reserved;
  if (!item || item.st === "blocked" || item.disp < needed)
    throw Error(`Stock insuficiente para asignar ${id}.`);
  item.disp -= needed;
  item.res += needed;
  item.st = stockStatus(item);
  lot.reserved = lot.qty;
}
export function blockOrWithdrawLot(draft: WarehouseState, id: string) {
  const lot = draft.lots.find((l) => l.lot === id);
  if (!lot) throw Error("Lote no encontrado.");
  const item = draft.items.find(
    (i) => i.sku === lot.sku && i.warehouse === lot.warehouse,
  );
  if (lot.status !== "blocked") {
    lot.status = "blocked";
    if (item) {
      item.st = "blocked";
      item.res -= lot.reserved;
      item.disp += lot.reserved;
    }
    lot.reserved = 0;
  } else {
    if (!lot.qty) throw Error("El lote ya ha sido retirado.");
    if (!item || item.res < lot.reserved || item.disp < lot.qty - lot.reserved)
      throw Error("El stock del lote no coincide con el inventario.");
    item.res -= lot.reserved;
    item.disp -= lot.qty - lot.reserved;
    draft.movements.unshift({
      id: `MV-${crypto.randomUUID().slice(0, 8)}`,
      date: new Date().toISOString().slice(0, 10),
      time: new Date().toLocaleTimeString("es-ES"),
      warehouse: lot.warehouse,
      type: "Ajuste",
      sku: lot.sku,
      itemName: lot.itemName,
      qty: -lot.qty,
      origin: lot.location,
      destination: "Retirada",
      operator: "Usuario local",
      reference: lot.lot,
      lot: lot.lot,
      note: "Retirada de lote bloqueado",
    });
    lot.qty = 0;
    lot.reserved = 0;
    if (item) {
      const hasOtherBlocked = draft.lots.some(
        (l) =>
          l.sku === item.sku &&
          l.warehouse === item.warehouse &&
          l.status === "blocked" &&
          l.qty > 0,
      );
      if (!hasOtherBlocked) {
        item.st = "ok";
        item.st = stockStatus(item);
      }
    }
  }
}

export function advanceTransfer(draft: WarehouseState, code: string) {
  const transfer = draft.transfersList.find((t) => t.code === code);
  if (!transfer?.lines?.length)
    throw Error("El traspaso no contiene líneas operativas.");
  if (transfer.status === "En preparación") {
    for (const line of transfer.lines) {
      const item = draft.items.find(
        (i) => i.sku === line.sku && i.warehouse === transfer.origin,
      );
      if (!item || item.st === "blocked" || item.res < line.qty)
        throw Error("No hay stock reservado suficiente para la recogida.");
      item.res -= line.qty;
      draft.movements.unshift({
        id: `MV-${crypto.randomUUID().slice(0, 8)}`,
        date: new Date().toISOString().slice(0, 10),
        time: new Date().toLocaleTimeString("es-ES"),
        warehouse: transfer.origin,
        type: "Traspaso",
        sku: item.sku,
        itemName: item.name,
        qty: -line.qty,
        origin: item.loc,
        destination: transfer.destination,
        operator: "Usuario local",
        reference: transfer.code,
      });
    }
    transfer.status = "En tránsito";
  } else if (transfer.status === "En tránsito") {
    for (const line of transfer.lines) {
      const origin = draft.items.find(
        (i) => i.sku === line.sku && i.warehouse === transfer.origin,
      )!;
      if (
        !draft.items.some(
          (i) => i.sku === line.sku && i.warehouse === transfer.destination,
        )
      )
        draft.items.push({
          ...origin,
          warehouse: transfer.destination,
          disp: 0,
          res: 0,
          loc: line.location,
          st: "out",
        });
      recordMovement(draft, {
        sku: line.sku,
        itemName: origin.name,
        warehouse: transfer.destination,
        type: "Traspaso",
        qty: line.qty,
        origin: transfer.origin,
        destination: line.location,
        note: transfer.code,
      });
    }
    transfer.status = "Recibido";
  } else throw Error("El traspaso no admite esta transición.");
}
