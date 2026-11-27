import type { InventoryItem, StockStatus, TransferLine } from "../types";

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
