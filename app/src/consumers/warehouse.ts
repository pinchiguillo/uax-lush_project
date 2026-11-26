import { useSyncExternalStore } from "react";
import * as seed from "./fixtures";
import { sessionConsumer } from "./sessions";
import { restoreGeneralSettings, validateFiscalIdentity, validateGeneralSettings, validateRequestReason } from "./legal";
import type { EditableGeneralSettings } from "./legal";
export { LegalValidationError } from "./legal";
export type { FieldErrors, GeneralSettings, EditableGeneralSettings } from "./legal";
import type {
  FloorConfig,
  InventoryItem,
  MovementType,
  StockStatus,
} from "../types";
import {
  actor,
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
    date: seed.relativeIsoDate(m.date.includes("1 oct") ? -2 : -1),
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
    ...structuredClone(seed.initialGeneralSettings),
    occupancyWarningPct: 85,
    occupancyCriticalPct: 95,
    urgentExpiryDays: 7,
    warningExpiryDays: 30,
    mapLegendRanges: {
      occupancy: [
        { label: "Sin existencias", token: "var(--occ-empty)" },
        { label: "Con existencias", token: "var(--occ-mid)" },
        { label: "Bloqueada", token: "var(--occ-blocked)" },
      ],
      abc: [
        { label: "A, alta rotación", token: "var(--success-soft)" },
        { label: "B, rotación media", token: "var(--primary-soft)" },
        { label: "C, baja rotación", token: "var(--warning-soft)" },
      ],
      alerts: [
        { label: "Sin alertas", token: "var(--bg-muted)" },
        { label: "Stock bajo mínimo", token: "var(--warning-solid)" },
      ],
    },
  },
  legalProfile: structuredClone(seed.initialLegalProfile),
  defaultFloorConfig: structuredClone(seed.defaultFloorConfig) as FloorConfig,
  states: structuredClone(seed.states),
  movementTone: { ...seed.movementTone },
  receiptTone: { ...seed.receiptTone },
  shipmentTone: { ...seed.shipmentTone },
  countTone: { ...seed.countTone },
  statusMeta: structuredClone(seed.statusMeta),
  operationalPolicy: { ...seed.operationalPolicy },
  reportPeriods: structuredClone(seed.reportPeriods),
  reportPolicy: { ...seed.reportPolicy },
  abcBreakdown: structuredClone(seed.abcBreakdown),
  shrinkageReasons: structuredClone(seed.shrinkageReasons),
  defaultReportMetrics: { ...seed.defaultReportMetrics },
  reportRotationByPeriod: { ...seed.reportRotationByPeriod } as Record<number, string>,
  warehouseBenchmarks: structuredClone(seed.warehouseBenchmarks),
  reportRecommendations: structuredClone(seed.reportRecommendations),
  legalRequirementsSpec: structuredClone(seed.legalRequirementsSpec),
  roleDescriptions: structuredClone(seed.roleDescriptions),
  roleLevels: [...seed.roleLevels],
  rolePolicy: { ...seed.rolePolicy },
  movementTypes: [...seed.movementTypes],
  pickingMethods: structuredClone(seed.pickingMethods),
  vehicleCatalog: structuredClone(seed.vehicleCatalog),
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
        floorConfigByWarehouse: Object.fromEntries(Object.entries({ ...snapshot.floorConfigByWarehouse, ...parsed.floorConfigByWarehouse }).map(([code, config]) => [code, { ...seed.defaultFloorConfig, ...(config as import("../types").FloorConfig) }])),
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
        settings: restoreGeneralSettings(snapshot.settings, parsed.settings),
        legalRequirementsSpec: structuredClone(seed.legalRequirementsSpec),
        legalProfile: parsed.legalProfile?.organizationId === seed.initialLegalProfile.organizationId
          ? { ...structuredClone(seed.initialLegalProfile), ...parsed.legalProfile }
          : { ...structuredClone(seed.initialLegalProfile), legacyAddress: parsed.settings?.address ?? null },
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
  return structuredClone(current);
}

function persistState(draft: WarehouseState) {
  if (typeof localStorage === "undefined") return;
  localStorage.setItem(key, JSON.stringify(draft));
}

const listeners = new Set<() => void>();

export function canManageGeneralSettings(state: WarehouseState, auth = sessionConsumer.getSnapshot()) {
  const permission = auth.organizationPermissions?.[auth.activeOrgId];
  return auth.activeOrgId === state.legalProfile.organizationId
    && auth.organizations.some((org) => org.id === auth.activeOrgId && org.available)
    && permission?.manageGeneralSettings === true && !permission.readOnlySupport;
}

function authorizeGeneralSettings(state: WarehouseState, organizationId: string, expectedVersion: number) {
  if (organizationId !== state.legalProfile.organizationId || !canManageGeneralSettings(state)) throw Error("No tienes permiso para gestionar los datos de esta organización.");
  if (expectedVersion !== state.legalProfile.version) throw Error("Los datos han cambiado. Recarga la configuración antes de guardar.");
  return sessionConsumer.getSnapshot().user.email;
}

type TransferDraft = { originWh: string; destWh: string; carrier: string; vehicleType: string; pickupDate: string };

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
        if (typeof entry !== "object" || entry === null)
          throw Error("Cada artículo debe ser un objeto.");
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
    if (input.type === "Traspaso") throw Error("Crea el traspaso desde el formulario de origen y destino.");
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
        if (!input.dock) throw Error("Selecciona un muelle.");
        d.receipts.unshift({
          code: `RC-${crypto.randomUUID().slice(0, 8)}`,
          supplier: input.supplier || "",
          warehouse: input.warehouse,
          dock: input.dock,
          // Mismo formato corto que los datos existentes ("25 nov"), no ISO.
          eta: new Date(input.date || Date.now()).toLocaleDateString("es", { day: "numeric", month: "short", timeZone: "UTC" }),
          status: "Control de calidad",
          palletsReceived: 1,
          palletsExpected: 1,
          unitsReceived: input.qty,
          unitsExpected: input.qty,
          operator: actor(),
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
          operator: actor(),
          startedAt: `Hoy, ${new Date().toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" })}`,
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
      if (!r.lines.some((line) => line.received > 0))
        throw Error("No hay unidades recibidas.");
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
      // La barra y los contadores reflejan lo confirmado.
      r.palletsReceived = r.palletsExpected;
      r.unitsReceived = r.lines.reduce((n, line) => n + line.received, 0);
      r.status = "Confirmada";
    });
  },

  async reportReceiptIncident(code: string, reason: string) {
    await this.mutate((d) => {
      const r = d.receipts.find((item) => item.code === code);
      if (!r) throw Error("Recepción no encontrada.");
      if (r.status === "Confirmada")
        throw Error("La recepción ya está cerrada.");
      r.status = "Incidencia";
      r.notes = reason.trim();
    });
  },

  async launchPickingWave(scope: string) {
    await this.mutate((d) => {
      const pending = d.shipments.filter(
        (s) =>
          (scope === "all" || s.warehouse === scope) &&
          s.status === "Pendiente",
      );
      if (!pending.length)
        throw Error("No hay expediciones pendientes para lanzar.");
      pending.forEach((s) => {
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
    dock: string;
    vehicleType: string;
    instructions: string;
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
      if (!/^\d{4}-\d{2}-\d{2}$/.test(input.pickupDate))
        throw Error("Indica una fecha de recogida válida.");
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
        dock: input.dock,
        vehicleType: input.vehicleType,
        instructions: input.instructions,
        pallets: totals.pallets,
        units: totals.units,
        linesCount: input.lines.length,
        createdBy: actor(),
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
      if (c.status !== "Pendiente de aprobar")
        throw Error("Solo se puede pedir un segundo conteo de un recuento pendiente de aprobar.");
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

  saveTransferDraft(draft: TransferDraft & { lines: import("../types").TransferLine[] }) {
    localStorage.setItem("estiba-transfer-draft", JSON.stringify({ ...draft, lines: draft.lines.map(({ sku, qty }) => ({ sku, qty })) }));
  },
  clearTransferDraft() {
    try { localStorage.removeItem("estiba-transfer-draft"); } catch { /* sin almacenamiento: no hay borrador que borrar */ }
  },
  restoreTransferDraft() {
    let saved: (TransferDraft & { lines?: { sku: string; qty: number }[] }) | null = null;
    try { saved = JSON.parse(localStorage.getItem("estiba-transfer-draft") || "null"); } catch { /* se trata como borrador no válido */ }
    if (!saved || !Array.isArray(saved.lines)) throw Error("No hay un borrador válido guardado.");
    const lines = saved.lines.map((line) => {
      const base = snapshot.transferSeed.find((item) => item.sku === line.sku);
      if (!base || !Number.isInteger(line.qty) || line.qty < 0) throw Error("Borrador no válido.");
      return { ...base, qty: line.qty };
    });
    return { ...saved, lines };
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
      if (d.people.length >= d.planSummary.maxPeople)
        throw Error("Se alcanzó el máximo de personas del plan.");
      d.people.push({
        name: cleanEmail,
        job: "Invitación pendiente",
        role,
        wh: d.warehouses.map(() => "Sin acceso"),
        last: "Pendiente",
      });
    });
  },

  async saveGeneralSettings(input: { organizationId: string; expectedVersion: number; settings: EditableGeneralSettings }) {
    await this.mutate((d) => {
      const actor = authorizeGeneralSettings(d, input.organizationId, input.expectedVersion);
      const next = validateGeneralSettings(input.settings, d.pickingMethods.map((method) => method.value));
      const fields = Object.keys(next).filter((key) => JSON.stringify(next[key as keyof typeof next]) !== JSON.stringify(d.settings[key as keyof typeof next]));
      const pendingBillingEmail = next.billingEmail === d.settings.billingEmail ? null : next.billingEmail;
      if (!fields.length && d.legalProfile.pendingBillingEmail === pendingBillingEmail) return;
      d.legalProfile.history.push({ version: d.legalProfile.version, actor, at: new Date().toISOString(), fields, previousSettings: structuredClone(d.settings) });
      d.legalProfile.pendingBillingEmail = pendingBillingEmail;
      d.settings = { ...d.settings, ...next, billingEmail: d.settings.billingEmail, fefo: d.pickingMethods.find((method) => method.value === next.picking)!.fefo };
      d.legalProfile.version += 1;
      d.legalProfile.effectiveAt = new Date().toISOString();
      d.legalProfile.legacyAddress = null;
    });
  },

  async requestLegalChange(input: { organizationId: string; expectedVersion: number; kind: "identity" | "privacy"; reason: string; proposedIdentity?: { legalName: string; taxId: string } }) {
    await this.mutate((d) => {
      const actor = authorizeGeneralSettings(d, input.organizationId, input.expectedVersion);
      if (input.kind !== "identity" && input.kind !== "privacy") throw Error("Tipo de solicitud no admitido.");
      const reason = validateRequestReason(input.reason);
      const proposedIdentity = input.kind === "identity" && input.proposedIdentity ? validateFiscalIdentity(input.proposedIdentity) : undefined;
      if (d.legalProfile.requests.some((request) => request.kind === input.kind && request.status === "pending")) throw Error("Ya existe una solicitud de este tipo pendiente de revisión.");
      d.legalProfile.requests.push({ id: crypto.randomUUID(), organizationId: input.organizationId, actor, kind: input.kind, status: "pending", createdAt: new Date().toISOString(), reason, proposedIdentity });
      d.legalProfile.version += 1;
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
  return selector(useWarehouse());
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


/** Resolve a real active warehouse; never invent a warehouse for an empty catalog. */
export function resolveWarehouse(warehouses: WarehouseState["warehouses"], requested?: string | null): string {
  const active = warehouses.filter((w) => w.active !== false);
  return active.find((w) => w.code === requested)?.code ?? active[0]?.code ?? "";
}

export function buildFloorPlan(config: FloorConfig) {
  const pad = (value: number) => String(value).padStart(2, "0");
  return {
    ...config,
    aisles: Array.from({ length: config.aislesCount }, (_, a) => ({
      code: pad(a + 1),
      locations: Array.from({ length: config.racksPerAisle }, (_, b) => `${pad(a + 1)}-${pad(b + 1)}-${config.storageLevel}`),
    })),
    picking: Array.from({ length: config.pickingRows }, (_, a) => ({
      code: `${config.pickingPrefix}-${pad(a + 1)}`,
      locations: Array.from({ length: config.pickingCols }, (_, b) => `${config.pickingPrefix}-${pad(a + 1)}-${pad(b + 1)}`),
    })),
  };
}

export function selectFloorPlan(state: WarehouseState, warehouse: string) {
  const config = state.floorConfigByWarehouse[warehouse];
  if (!config) return null;
  return buildFloorPlan(config);
}

export function selectRackElevation(state: WarehouseState, warehouse: string, location: string | null) {
  const config = state.floorConfigByWarehouse[warehouse];
  const aisle = location?.split("-")[0];
  if (!config || !aisle || !/^\d+$/.test(aisle)) return [];
  const selectedModule = Number(location?.split("-")[1]);
  const modules = [...new Set([...config.elevationModules, ...(Number.isInteger(selectedModule) && selectedModule > 0 && selectedModule <= config.racksPerAisle ? [selectedModule] : [])])].sort((a, b) => a - b);
  return config.elevationLevels.map((level) => ({ level, modules: modules.map((module) => ({
    module, code: `${aisle}-${String(module).padStart(2, "0")}-${level}`,
  })) }));
}

export function selectTransferLines(state: WarehouseState, lines: import("../types").TransferLine[], origin: string, destination: string) {
  return lines.map((line) => {
    const source = state.items.find((item) => item.warehouse === origin && item.sku === line.sku);
    const target = state.items.find((item) => item.warehouse === destination && item.sku === line.sku);
    return { ...line, name: source?.name ?? line.name, avail: source?.disp ?? 0, min: source?.min ?? 0,
      dest: target?.loc ?? "", destStock: target?.disp ?? 0, destMin: target?.min ?? 0 };
  });
}

export function selectAllowedWarehouseRoles(state: WarehouseState, role: string) {
  return state.roleLevels.slice(0, state.roleLevels.indexOf(role) + 1);
}

export function selectShipmentContext(state: WarehouseState, scope: string, shipmentCode?: string) {
  const shipment = state.shipments.find((s) => s.code === shipmentCode);
  const skus = new Set(state.shipmentLines[shipmentCode ?? ""]?.map((line) => line.sku));
  const counts = new Map<string, number>();
  for (const shipment of state.shipments) {
    if ((scope === "all" || shipment.warehouse === scope) && shipment.status === "Con retraso") {
      counts.set(shipment.warehouse, (counts.get(shipment.warehouse) ?? 0) + 1);
    }
  }
  return {
    lateSummary: [...counts.entries()].sort((a, b) => b[1] - a[1]).map(([code, count]) => `${code}: ${count}`).join(" · "),
    needsReplenishment: !!shipment && state.items.some((item) => item.warehouse === shipment.warehouse && skus.has(item.sku) && item.disp < item.min),
  };
}

export function selectMapFocus(state: WarehouseState, warehouse: string, location: string | null) {
  if (!location) return null;
  const plan = selectFloorPlan(state, warehouse);
  if (!plan) return null;
  const picking = plan.picking.flatMap((row) => row.locations);
  if (picking.includes(location)) return location;
  const rack = location.slice(0, location.lastIndexOf("-"));
  return plan.aisles.flatMap((aisle) => aisle.locations).find((code) => code.slice(0, code.lastIndexOf("-")) === rack) ?? null;
}
