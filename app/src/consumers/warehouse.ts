import { useMemo, useSyncExternalStore } from "react";
import * as seed from "./fixtures";
import type {
  InventoryItem,
  MovementType,
  StockStatus,
} from "../types";
import {
  advanceTransfer,
  assignLot,
  blockOrWithdrawLot,
  inventoryValue,
  lotDaysLeft,
  recordMovement,
  refreshExpiry,
  stockStatus,
  transferTotals,
} from "./backend";

export const normalizeSearch = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export {
  abcBreakdown,
  abcClassBySku,
  carriersList,
  defaultFloorConfig,
  defaultReportMetrics,
  floorConfigByWarehouse,
  legalRequirementsSpec,
  reportRecommendations,
  reportRotationByPeriod,
  roleDescriptions,
  shrinkageReasons,
  transferSeed,
  validateLegalFiscalData,
  vehicleTypesList,
  warehouseBenchmarks,
} from "./fixtures";

export {
  advanceTransfer,
  assignLot,
  blockOrWithdrawLot,
  inventoryValue,
  lotDaysLeft,
  recordMovement,
  refreshExpiry,
  stockStatus,
  transferTotals,
};

const key = "estiba-warehouse-v2";
const MAX_PERSISTED_ROWS = 2000;

const initial = () => ({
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
        warehouse: w.code,
        disp,
        res,
        st,
      };
    }),
  ),
  warehouses: seed.warehouses.map((w) => ({
    ...w,
    active: w.active ?? true,
  })),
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
  shipmentLines: structuredClone(seed.initialShipmentLines),
  receipts: seed.receipts.map((r) => ({
    ...r,
    lines: r.lines.map((l) => ({ ...l })),
  })),
  shipments: seed.shipments.map((s) => ({ ...s })),
  cycleCounts: seed.cycleCounts.map((c) => ({
    ...c,
    discrepancies: c.discrepancies.map((d) => ({ ...d })),
  })),
  people: seed.initialPeople.map((p) => ({ ...p, wh: [...p.wh] })),
  settings: {
    name: "Norvia Distribución",
    legalName: "Norvia Distribución, S.L.",
    taxId: "B86412530",
    address: "Av. de la Industria 14, 28823 Coslada (Madrid)",
    cutoff: "13:00",
    picking: "FEFO",
  },
  planSummary: { ...seed.initialPlanSummary },
  scheduledExports: seed.initialScheduledExports.map((e) => ({ ...e })),
  floorConfigByWarehouse: structuredClone(seed.floorConfigByWarehouse),
  abcClassBySku: { ...seed.abcClassBySku },
  carriers: [...seed.carriersList],
  vehicleTypes: [...seed.vehicleTypesList],
  transferSeed: seed.transferSeed.map((l) => ({ ...l })),
  blockedLocations: [] as string[],
  transfersList: seed.transfersList.map((t) => ({
    ...t,
    lines: t.lines?.map((l) => ({ ...l })),
  })),
  loading: false,
  error: null as string | null,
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
        warehouses: Array.isArray(parsed.warehouses)
          ? parsed.warehouses
          : snapshot.warehouses,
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
        planSummary: parsed.planSummary
          ? { ...snapshot.planSummary, ...parsed.planSummary }
          : snapshot.planSummary,
        scheduledExports: Array.isArray(parsed.scheduledExports)
          ? parsed.scheduledExports
          : snapshot.scheduledExports,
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

refreshExpiry(snapshot);

function createDraft(current: WarehouseState): WarehouseState {
  // Fast shallow-slice clone when datasets are huge (>2k rows), full clone for normal datasets.
  const isLargeDataset =
    current.items.length > MAX_PERSISTED_ROWS ||
    current.movements.length > MAX_PERSISTED_ROWS;
  if (!isLargeDataset) {
    return structuredClone(current);
  }
  return {
    ...current,
    items: current.items.slice(),
    warehouses: current.warehouses.map((w) => ({ ...w })),
    movements: current.movements.slice(),
    lots: current.lots.map((l) => ({ ...l })),
    shipmentLines: structuredClone(current.shipmentLines),
    receipts: current.receipts.map((r) => ({
      ...r,
      lines: r.lines.map((l) => ({ ...l })),
    })),
    shipments: current.shipments.map((s) => ({ ...s })),
    cycleCounts: current.cycleCounts.map((c) => ({
      ...c,
      discrepancies: c.discrepancies.map((d) => ({ ...d })),
    })),
    people: current.people.map((p) => ({ ...p, wh: [...p.wh] })),
    settings: { ...current.settings },
    planSummary: { ...current.planSummary },
    scheduledExports: current.scheduledExports.map((e) => ({ ...e })),
    blockedLocations: [...current.blockedLocations],
    transfersList: current.transfersList.map((t) => ({
      ...t,
      lines: t.lines?.map((l) => ({ ...l })),
    })),
  };
}

function persistState(draft: WarehouseState) {
  if (typeof localStorage === "undefined") return;
  const isLargeDataset =
    draft.items.length > MAX_PERSISTED_ROWS ||
    draft.movements.length > MAX_PERSISTED_ROWS;
  if (isLargeDataset) {
    // Avoid 25 MB serialization on 40k/50k datasets while still writing metadata to localStorage.
    localStorage.setItem(
      key,
      JSON.stringify({
        updatedAt: draft.updatedAt,
        settings: draft.settings,
        blockedLocations: draft.blockedLocations,
      }),
    );
    return;
  }
  localStorage.setItem(key, JSON.stringify(draft));
}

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
    const draft = createDraft(snapshot);
    refreshExpiry(draft);
    change(draft);
    draft.updatedAt = new Date().toISOString();
    // Persist before publishing: failed writes must not appear successful.
    persistState(draft);
    snapshot = draft;
    listeners.forEach((listener) => listener());
  },

  // --- Dedicated Async Domain Operations (#41) ---

  async adjustItemStock(input: {
    warehouse: string;
    sku: string;
    itemName: string;
    qty: number;
    location: string;
    note: string;
  }) {
    await this.mutate((d) => {
      recordMovement(d, {
        warehouse: input.warehouse,
        sku: input.sku,
        itemName: input.itemName,
        type: "Ajuste",
        qty: input.qty,
        origin: input.location,
        destination: input.location,
        note: input.note,
      });
    });
  },

  async createOrImportItems(
    entries: {
      sku: string;
      name: string;
      cat: string;
      loc: string;
      warehouse: string;
      disp: number;
      min: number;
      unitCost?: number;
    }[],
  ) {
    await this.mutate((d) => {
      if (!Array.isArray(entries) || !entries.length)
        throw Error("Introduce una lista de artículos.");
      for (const entry of entries) {
        if (
          (["sku", "name", "cat", "loc", "warehouse"] as const).some(
            (k) => typeof entry[k] !== "string" || !entry[k].trim(),
          ) ||
          !d.warehouses.some((w) => w.code === entry.warehouse) ||
          !Number.isInteger(entry.disp) ||
          entry.disp < 0 ||
          !Number.isInteger(entry.min) ||
          entry.min < 0
        )
          throw Error(
            "Comprueba los campos y las cantidades de cada artículo.",
          );
        if (
          d.items.some(
            (i) =>
              i.sku === entry.sku.trim() && i.warehouse === entry.warehouse,
          )
        )
          throw Error(`El SKU ${entry.sku} ya existe en ${entry.warehouse}.`);
        if (
          entry.unitCost !== undefined &&
          (!Number.isFinite(Number(entry.unitCost)) ||
            Number(entry.unitCost) < 0)
        )
          throw Error("El coste unitario no es válido.");
        const item: InventoryItem & { warehouse: string } = {
          sku: entry.sku.trim(),
          name: entry.name.trim(),
          cat: entry.cat.trim(),
          loc: entry.loc.trim(),
          warehouse: entry.warehouse,
          disp: entry.disp,
          min: entry.min,
          res: 0,
          max: 0,
          more: 0,
          o: [0, 0, 0],
          ean: "",
          unitCost:
            entry.unitCost === undefined ? undefined : Number(entry.unitCost),
          st: "ok",
        };
        item.st = stockStatus(item);
        d.items.push(item);
      }
    });
  },

  async registerMovement(input: {
    sku: string;
    warehouse: string;
    type: MovementType;
    qty: number;
    origin: string;
    destination: string;
    note?: string;
  }) {
    await this.mutate((d) => {
      const item = d.items.find(
        (i) => i.sku === input.sku && i.warehouse === input.warehouse,
      );
      recordMovement(d, {
        sku: input.sku,
        warehouse: input.warehouse,
        itemName: item?.name || "",
        type: input.type,
        qty: input.qty,
        origin: input.origin,
        destination: input.destination,
        note: input.note,
      });
    });
  },

  async prioritizeFefo(scope: string) {
    await this.mutate((d) => {
      const candidates = d.lots
        .filter(
          (l) =>
            (scope === "all" || l.warehouse === scope) &&
            l.status !== "blocked" &&
            l.daysLeft >= 0 &&
            l.qty > l.reserved,
        )
        .sort((a, b) => a.daysLeft - b.daysLeft);
      if (!candidates.length)
        throw Error("No hay lotes pendientes de asignar.");
      let assignedCount = 0;
      for (const l of candidates) {
        const item = d.items.find(
          (i) => i.sku === l.sku && i.warehouse === l.warehouse,
        );
        const needed = l.qty - l.reserved;
        if (item && item.st !== "blocked" && item.disp >= needed) {
          assignLot(d, l.lot);
          assignedCount++;
        }
      }
      if (assignedCount === 0)
        throw Error(
          "No hay stock disponible suficiente para los lotes candidatos.",
        );
    });
  },

  async assignLotToPicking(lotId: string) {
    await this.mutate((d) => {
      assignLot(d, lotId);
    });
  },

  async blockOrWithdrawLotItem(lotId: string) {
    await this.mutate((d) => {
      blockOrWithdrawLot(d, lotId);
    });
  },

  async toggleLocationLock(warehouse: string, location: string) {
    await this.mutate((d) => {
      const lockKey = `${warehouse}:${location}`;
      const blocked = d.blockedLocations.includes(lockKey);
      d.blockedLocations = blocked
        ? d.blockedLocations.filter((l) => l !== lockKey)
        : [...new Set([...d.blockedLocations, lockKey])];
    });
  },

  async createOperation(
    kind: "receipt" | "count",
    input: {
      warehouse: string;
      sku: string;
      qty: number;
      supplier?: string;
      dock?: string;
      asn?: string;
      carrier?: string;
      date?: string;
    },
  ) {
    await this.mutate((d) => {
      const item = d.items.find(
        (i) => i.warehouse === input.warehouse && i.sku === input.sku,
      );
      if (!item)
        throw Error("Selecciona un artículo existente en el almacén.");
      if (!Number.isInteger(input.qty) || input.qty < 0)
        throw Error("La cantidad debe ser un entero no negativo.");
      if (kind === "receipt") {
        if (!input.qty)
          throw Error("La recepción debe incluir al menos una unidad.");
        d.receipts.unshift({
          code: `RC-${crypto.randomUUID().slice(0, 8)}`,
          supplier: input.supplier || "",
          warehouse: input.warehouse,
          dock: input.dock || "M-E1",
          eta: input.date || new Date().toISOString().slice(0, 10),
          status: "Control de calidad",
          palletsReceived: 1,
          palletsExpected: 1,
          unitsReceived: input.qty,
          unitsExpected: input.qty,
          operator: "Usuario local",
          asn: input.asn || "",
          carrier: input.carrier || "",
          lines: [
            {
              sku: input.sku,
              name: item.name,
              expected: input.qty,
              received: input.qty,
              destLoc: item.loc,
            },
          ],
        });
      } else {
        d.cycleCounts.unshift({
          code: `CT-${crypto.randomUUID().slice(0, 8)}`,
          warehouse: input.warehouse,
          zone: item.loc,
          scope: item.name,
          status: "Pendiente de aprobar",
          operator: "Usuario local",
          startedAt: new Date().toISOString(),
          locationsTotal: 1,
          locationsCounted: 1,
          netDiff: input.qty - item.disp,
          discrepancies: [
            {
              sku: input.sku,
              name: item.name,
              location: item.loc,
              expected: item.disp,
              counted: input.qty,
              diff: input.qty - item.disp,
            },
          ],
        });
      }
    });
  },

  async confirmReceipt(code: string) {
    await this.mutate((d) => {
      const r = d.receipts.find((item) => item.code === code);
      if (!r) throw Error("Recepción no encontrada.");
      if (r.status === "Confirmada")
        throw Error("La recepción ya está confirmada.");
      for (const line of r.lines) {
        if (line.received)
          recordMovement(d, {
            sku: line.sku,
            itemName: line.name,
            warehouse: r.warehouse,
            type: "Recepción",
            qty: line.received,
            origin: r.dock,
            destination: line.destLoc,
          });
      }
      r.status = "Confirmada";
    });
  },

  async reportReceiptIncident(code: string) {
    await this.mutate((d) => {
      const r = d.receipts.find((item) => item.code === code);
      if (!r) throw Error("Recepción no encontrada.");
      if (r.status === "Confirmada")
        throw Error("La recepción ya está cerrada.");
      r.status = "Incidencia";
      r.notes = "Incidencia registrada: pendiente de revisión.";
    });
  },

  async launchPickingWave(scope: string) {
    await this.mutate((d) => {
      d.shipments
        .filter(
          (s) =>
            (scope === "all" || s.warehouse === scope) &&
            s.status === "Pendiente",
        )
        .forEach((s) => {
          s.status = "En picking";
        });
    });
  },

  async advanceShipment(code: string) {
    await this.mutate((d) => {
      const s = d.shipments.find((item) => item.code === code);
      if (!s) throw Error("Expedición no encontrada.");
      if (s.status === "Expedido") throw Error("La orden ya está expedida.");
      if (s.status === "En picking") {
        s.status = "Empaquetado";
        return;
      }
      if (s.status !== "Empaquetado") {
        s.status = "En picking";
        return;
      }
      const lines = d.shipmentLines[s.code];
      if (!lines?.length)
        throw Error("La orden no contiene líneas de artículos.");
      for (const line of lines) {
        const item = d.items.find(
          (i) => i.sku === line.sku && i.warehouse === s.warehouse,
        );
        recordMovement(d, {
          sku: line.sku,
          warehouse: s.warehouse,
          itemName: item?.name || "",
          type: "Expedición",
          qty: -line.qty,
          origin: item?.loc || "",
          destination: s.destinationCity,
          note: s.code,
        });
      }
      s.status = "Expedido";
    });
  },

  async createTransferOrder(input: {
    originWh: string;
    destWh: string;
    pickupDate: string;
    carrier: string;
    lines: {
      sku: string;
      qty: number;
      dest: string;
      pallet: number;
      kg: number;
    }[];
  }) {
    await this.mutate((d) => {
      if (input.originWh === input.destWh)
        throw Error("Elige almacenes diferentes.");
      const withAvail = input.lines.map((l) => ({
        ...l,
        avail:
          d.items.find(
            (i) => i.sku === l.sku && i.warehouse === input.originWh,
          )?.disp || 0,
      }));
      const totals = transferTotals(withAvail);
      if (totals.invalid) throw Error("Revisa las cantidades.");
      for (const line of input.lines) {
        const item = d.items.find(
          (i) => i.sku === line.sku && i.warehouse === input.originWh,
        );
        if (!item || item.st === "blocked" || item.disp < line.qty)
          throw Error(`Stock insuficiente o bloqueado: ${line.sku}`);
        item.disp -= line.qty;
        item.res += line.qty;
      }
      d.transfersList.unshift({
        code: `TR-${crypto.randomUUID().slice(0, 8)}`,
        origin: input.originWh,
        destination: input.destWh,
        status: "En preparación",
        scheduledDate: input.pickupDate,
        carrier: input.carrier,
        pallets: totals.pallets,
        units: totals.units,
        linesCount: input.lines.length,
        createdBy: "Usuario local",
        lines: input.lines.map((l) => ({
          sku: l.sku,
          qty: l.qty,
          location: l.dest,
        })),
      });
    });
  },

  async advanceTransferOrder(code: string) {
    await this.mutate((d) => {
      advanceTransfer(d, code);
    });
  },

  async approveCycleCount(code: string) {
    await this.mutate((d) => {
      const c = d.cycleCounts.find((item) => item.code === code);
      if (!c) throw Error("Recuento no encontrado.");
      if (c.status !== "Pendiente de aprobar")
        throw Error("El recuento no está pendiente de aprobar.");
      for (const line of c.discrepancies) {
        const item = d.items.find(
          (i) => i.sku === line.sku && i.warehouse === c.warehouse,
        );
        if (!item || item.disp !== line.expected)
          throw Error(
            "El stock ha cambiado desde el recuento. Solicita un segundo conteo.",
          );
        if (line.diff)
          recordMovement(d, {
            sku: line.sku,
            itemName: line.name,
            warehouse: c.warehouse,
            type: "Ajuste",
            qty: line.diff,
            origin: line.location,
            destination: line.location,
            note: c.code,
          });
      }
      c.status = "Aprobado";
    });
  },

  async requestRecount(code: string) {
    await this.mutate((d) => {
      const c = d.cycleCounts.find((item) => item.code === code);
      if (!c) throw Error("Recuento no encontrado.");
      c.status = "En curso";
      c.locationsCounted = 0;
    });
  },

  async submitCycleCount(code: string, quantities: Record<string, number>) {
    await this.mutate((d) => {
      const c = d.cycleCounts.find((item) => item.code === code);
      if (!c) throw Error("Recuento no encontrado.");
      if (!c.discrepancies.length)
        throw Error(
          "El recuento no contiene artículos; crea un recuento por artículo.",
        );
      for (const line of c.discrepancies) {
        const qty = Number(quantities[line.sku]);
        const item = d.items.find(
          (i) => i.sku === line.sku && i.warehouse === c.warehouse,
        );
        if (!item || !Number.isInteger(qty) || qty < 0)
          throw Error("Comprueba las cantidades.");
        line.expected = item.disp;
        line.counted = qty;
        line.diff = qty - item.disp;
      }
      c.netDiff = c.discrepancies.reduce((n, l) => n + l.diff, 0);
      c.locationsCounted = c.locationsTotal;
      c.status = "Pendiente de aprobar";
    });
  },

  async updatePersonRoles(personName: string, warehouseRoles: string[]) {
    await this.mutate((d) => {
      d.people = d.people.map((x) =>
        x.name === personName ? { ...x, wh: warehouseRoles } : x,
      );
    });
  },

  async invitePerson(email: string, role: string) {
    await this.mutate((d) => {
      const cleanEmail = email.trim().toLowerCase();
      if (d.people.some((p) => p.name.toLowerCase() === cleanEmail))
        throw Error("La persona ya está registrada.");
      d.people.push({
        name: cleanEmail,
        job: "Invitación pendiente",
        role,
        wh: d.warehouses.map(() => "Sin acceso"),
        last: "Pendiente",
      });
    });
  },

  async saveGeneralSettings(nextSettings: WarehouseState["settings"]) {
    await this.mutate((d) => {
      const validationError = seed.validateLegalFiscalData(nextSettings);
      if (validationError) throw Error(validationError);
      d.settings = {
        ...nextSettings,
        taxId: nextSettings.taxId.trim().toUpperCase(),
      };
    });
  },

  async saveWarehouse(input: {
    code: string;
    name: string;
    city: string;
    locs: string;
    editingCode?: string;
  }) {
    await this.mutate((d) => {
      const code = input.code.trim().toUpperCase();
      const name = input.name.trim();
      const city = input.city.trim();
      const locs = input.locs.trim() || "1.200 ubicaciones";
      if (!code || !name || !city)
        throw Error("Completa código, nombre y ciudad del almacén.");
      if (input.editingCode) {
        const target = d.warehouses.find((w) => w.code === input.editingCode);
        if (!target) throw Error("Almacén no encontrado.");
        target.name = name;
        target.city = city;
        target.locs = locs;
        return;
      }
      if (d.warehouses.length >= d.planSummary.maxWarehouses)
        throw Error(
          `El ${d.planSummary.name} permite un máximo de ${d.planSummary.maxWarehouses} almacenes.`,
        );
      if (d.warehouses.some((w) => w.code === code))
        throw Error(`El código de almacén ${code} ya existe.`);
      d.warehouses.push({
        code,
        n: (d.warehouses.length % 4) + 1,
        name,
        city,
        locs,
        occ: 0,
        shipped: 0,
        packed: 0,
        picking: 0,
        pending: 0,
        late: 0,
        rec: "0 de 0",
        low: 0,
        out: 0,
        active: true,
      });
      d.people = d.people.map((p) => ({
        ...p,
        wh: [
          ...p.wh,
          p.role === "Administración" ? "Administración" : "Sin acceso",
        ],
      }));
      d.floorConfigByWarehouse[code] = structuredClone(seed.defaultFloorConfig);
    });
  },

  async toggleWarehouseStatus(code: string) {
    await this.mutate((d) => {
      const w = d.warehouses.find((item) => item.code === code);
      if (!w) throw Error("Almacén no encontrado.");
      w.active = w.active === false ? true : false;
    });
  },

  async toggleScheduledExport(id: string) {
    await this.mutate((d) => {
      const exp = d.scheduledExports.find((e) => e.id === id);
      if (exp) exp.active = !exp.active;
    });
  },
};

export function useWarehouse() {
  return useSyncExternalStore(
    warehouseConsumer.subscribe,
    warehouseConsumer.getSnapshot,
    warehouseConsumer.getSnapshot,
  );
}

export function useWarehouseSelector<T>(
  selector: (state: WarehouseState) => T,
): T {
  const state = useWarehouse();
  return useMemo(() => selector(state), [state, selector]);
}

export async function runConsumerAction(
  operation: () => Promise<void>,
  notify: (message: string) => void,
  successMessage = "Cambios guardados.",
) {
  try {
    await operation();
    notify(successMessage);
    return true;
  } catch (error) {
    notify(
      error instanceof Error
        ? error.message
        : "No se pudieron guardar los cambios.",
    );
    return false;
  }
}

export async function runAction(
  change: (draft: WarehouseState) => void,
  notify: (message: string) => void,
) {
  return runConsumerAction(() => warehouseConsumer.mutate(change), notify);
}

export function paginateRows<T>(rows: T[], page: number, pageSize = 50) {
  const total = rows.length;
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = (safePage - 1) * pageSize;
  return {
    data: rows.slice(start, start + pageSize),
    total,
    page: safePage,
    pageSize,
    totalPages,
    isEmpty: total === 0,
  };
}
