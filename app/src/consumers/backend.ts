import type {
  InventoryItem,
  MovementRecord,
  StockStatus,
  TransferLine,
} from "../types";
import { sessionConsumer } from "./sessions";
import type { WarehouseState } from "./warehouse";

// Quien firma las operaciones es la persona de la sesión.
export const actor = () => {
  const { name, email } = sessionConsumer.getSnapshot().user;
  return name || email;
};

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

export function inventoryValue(items: InventoryItem[]) {
  let amount = 0;
  let missing = 0;
  for (let i = 0; i < items.length; i++) {
    const item = items[i];
    if (item.unitCost === undefined) {
      missing++;
    } else {
      amount += (item.disp + item.res) * item.unitCost;
    }
  }
  return { amount, missing };
}

export function transferTotals(
  lines: Pick<TransferLine, "qty" | "pallet" | "kg" | "avail">[],
) {
  return {
    units: lines.reduce((n, l) => n + l.qty, 0),
    pallets: lines.reduce((n, l) => n + Math.ceil(l.qty / l.pallet), 0),
    kg: Math.round(lines.reduce((n, l) => n + l.qty * l.kg, 0)),
    invalid:
      lines.length === 0 ||
      lines.some(
        (l) => !Number.isInteger(l.qty) || l.qty <= 0 || l.qty > l.avail,
      ),
  };
}

// Bloquea el lote y devuelve su reserva a disponible.
function blockLot(state: WarehouseState, lot: WarehouseState["lots"][number]) {
  const item = state.items.find(
    (i) => i.sku === lot.sku && i.warehouse === lot.warehouse,
  );
  lot.status = "blocked";
  if (item) {
    item.st = "blocked";
    item.res -= lot.reserved;
    item.disp += lot.reserved;
  }
  lot.reserved = 0;
}

export function refreshExpiry(state: WarehouseState) {
  for (const lot of state.lots) {
    lot.daysLeft = lotDaysLeft(lot.expiryDate);
    if (lot.qty > 0 && lot.daysLeft < 0) {
      if (lot.status !== "blocked") {
        blockLot(state, lot);
      } else {
        const item = state.items.find(
          (i) => i.sku === lot.sku && i.warehouse === lot.warehouse,
        );
        if (item) item.st = "blocked";
      }
    } else if (lot.status !== "blocked") {
      const urgentDays = state.settings?.urgentExpiryDays ?? 7;
      const warningDays = state.settings?.warningExpiryDays ?? 30;
      lot.status =
        lot.daysLeft <= urgentDays ? "urgent" : lot.daysLeft <= warningDays ? "warning" : "ok";
    }
  }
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
    (input.type === "Reubicación" || input.type === "Recepción" || (input.type === "Traspaso" && input.qty > 0)) &&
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
    operator: actor(),
    reference: "Operación local",
  });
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
    blockLot(draft, lot);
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
      operator: actor(),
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
        // Se resetea para que stockStatus recalcule sin el bloqueo.
        item.st = stockStatus({ ...item, st: "ok" });
      }
    }
  }
}

export function advanceTransfer(draft: WarehouseState, code: string) {
  const transfer = draft.transfersList.find((t) => t.code === code);
  if (!transfer?.lines?.length)
    throw Error("El traspaso no contiene líneas operativas.");
  if (
    transfer.status === "En preparación" ||
    transfer.status === "Sin recoger"
  ) {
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
        operator: actor(),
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
