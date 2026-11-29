import { useSyncExternalStore } from "react";
import * as config from "./config";
import { ApiError, api } from "./http";
import { sessionConsumer } from "./sessions";
import { toAnalytics, toWarehouseState, type RawAnalytics, type RawData } from "./adapters";
import { validateFiscalIdentity, validateGeneralSettings, validateRequestReason } from "./legal";
import type { EditableGeneralSettings, GeneralSettings, LegalProfileState } from "./legal";
export { LegalValidationError } from "./legal";
export type { FieldErrors, GeneralSettings, EditableGeneralSettings } from "./legal";
import type {
  Analytics,
  CycleCount,
  FloorConfig,
  InventoryItem,
  LotRecord,
  MovementRecord,
  MovementType,
  PlanSummary,
  Person,
  ReceiptOrder,
  ScheduledExport,
  ShipmentOrder,
  TransferLine,
  TransferRecord,
  WarehouseSettings,
  WarehouseSummary,
} from "../types";
import { inventoryValue, lotDaysLeft, stockStatus, transferTotals } from "./backend";

export const normalizeSearch = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

export { inventoryValue, lotDaysLeft, stockStatus, transferTotals };

// Estado inicial sin datos de ninguna organización: solo la configuración estática.
export const emptyState = () => ({
  items: [] as (InventoryItem & { warehouse: string })[],
  warehouses: [] as WarehouseSummary[],
  movements: [] as MovementRecord[],
  lots: [] as LotRecord[],
  shipmentLines: {} as Record<string, { sku: string; qty: number }[]>,
  receipts: [] as ReceiptOrder[],
  shipments: [] as ShipmentOrder[],
  cycleCounts: [] as CycleCount[],
  people: [] as Person[],
  settings: {
    name: "",
    legalName: "",
    taxId: "",
    fiscalAddress: { line1: "", line2: "", postalCode: "", city: "", provinceCode: "", countryCode: "" },
    billingEmail: "",
    billingContactName: "",
    privacyContactEmail: "",
    cutoff: "",
    picking: config.pickingMethods[0].value,
    fefo: config.pickingMethods[0].fefo,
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
  } as GeneralSettings & Omit<WarehouseSettings, keyof GeneralSettings | "address">,
  legalProfile: { organizationId: "", version: 0, effectiveAt: null, verification: "pending", pendingBillingEmail: null, legacyAddress: null, requests: [], history: [] } as LegalProfileState,
  defaultFloorConfig: structuredClone(config.defaultFloorConfig) as FloorConfig,
  states: structuredClone(config.states),
  movementTone: { ...config.movementTone },
  receiptTone: { ...config.receiptTone },
  shipmentTone: { ...config.shipmentTone },
  countTone: { ...config.countTone },
  statusMeta: structuredClone(config.statusMeta),
  operationalPolicy: { ...config.operationalPolicy },
  reportPeriods: structuredClone(config.reportPeriods),
  reportPolicy: { ...config.reportPolicy },
  shrinkageReasons: { ...config.shrinkageReasons },
  defaultReportMetrics: { serviceLevelTargetPct: config.serviceLevelTargetPct, serviceLevelNote: "" },
  analytics: null as Analytics | null,
  // Informes llevan su propia carga y error: un fallo de la analítica no debe tapar el resto de la app.
  analyticsLoading: false,
  analyticsError: null as string | null,
  legalRequirementsSpec: structuredClone(config.legalRequirementsSpec),
  roleDescriptions: structuredClone(config.roleDescriptions),
  roleLevels: [...config.roleLevels],
  rolePolicy: { ...config.rolePolicy },
  movementTypes: [...config.movementTypes],
  pickingMethods: structuredClone(config.pickingMethods),
  vehicleCatalog: structuredClone(config.vehicleCatalog),
  planSummary: { name: "", description: "", status: "", maxWarehouses: 0, maxPeople: 0, activePeopleCount: 0 } as PlanSummary,
  scheduledExports: [] as ScheduledExport[],
  floorConfigByWarehouse: {} as Record<string, FloorConfig>,
  abcClassBySku: {} as Record<string, "A" | "B" | "C">,
  carriers: [...config.carriersList],
  vehicleTypes: [...config.vehicleTypesList],
  transferSeed: [] as TransferLine[],
  blockedLocations: [] as string[],
  transfersList: [] as TransferRecord[],
  loading: false,
  error: null as string | null,
  updatedAt: new Date().toISOString(),
});

export type WarehouseState = ReturnType<typeof emptyState>;

let snapshot = emptyState();
const listeners = new Set<() => void>();
const emit = (next: WarehouseState) => {
  snapshot = next;
  listeners.forEach((listener) => listener());
};

// --- Datos en bruto de la API ---

const emptyRaw = (): RawData => ({
  warehouses: [], zones: [], locations: [], docks: [], categories: [], suppliers: [], products: [], lots: [], stockItems: [], stockPolicies: [],
  movements: [], lotAssignments: [], orders: [], orderLines: [], receptions: [], counts: [], transfers: [], members: [], invitations: [],
  legalRequests: [], scheduledExports: [],
  settings: {
    trade_name: "", legal_name: "", tax_id: "", fiscal_address: "", address_line2: "", postal_code: "", city: "", province: "", billing_email: "",
    privacy_email: "", billing_contact_name: "", country_code: "ES", cutoff_time: "", picking_policy: "FEFO", version: 0,
  },
  plan: { plan: "BASIC", status: "TRIAL", price: 0, max_warehouses: 0, max_people: 0, people: 0 },
});
const raw = emptyRaw();

export type Group = "layout" | "catalog" | "stock" | "movements" | "orders" | "receptions" | "transfers" | "counts" | "people" | "org";
const ALL_GROUPS: Group[] = ["layout", "catalog", "stock", "movements", "orders", "receptions", "transfers", "counts", "people", "org"];

// Listados paginados de cada grupo: clave de RawData → ruta.
const LISTS: Partial<Record<Group, Partial<Record<keyof RawData, string>>>> = {
  layout: { warehouses: "/api/warehouses", zones: "/api/zones", locations: "/api/locations", docks: "/api/docks" },
  catalog: { categories: "/api/categories", suppliers: "/api/suppliers", products: "/api/products", lots: "/api/lots" },
  stock: { stockItems: "/api/stock-items", stockPolicies: "/api/stock-policies", lotAssignments: "/api/lot-assignments" },
  orders: { orders: "/api/orders", orderLines: "/api/order-lines" },
  receptions: { receptions: "/api/receptions" },
  transfers: { transfers: "/api/transfers" },
  counts: { counts: "/api/cycle-counts" },
};

const MOVEMENT_DAYS = 90;

async function fetchGroup(group: Group): Promise<Partial<RawData>> {
  const entries = Object.entries(LISTS[group] ?? {}) as [keyof RawData, string][];
  const lists = await Promise.all(entries.map(async ([key, path]) => [key, await api.list(path)] as const));
  const found: Record<string, unknown> = Object.fromEntries(lists);
  if (group === "movements") {
    // Salen del más reciente al más antiguo: se corta al pasar la ventana.
    const since = Date.now() - MOVEMENT_DAYS * 86400000;
    const rows = await api.list<RawData["movements"][number]>("/api/stock-movements", { until: (m) => new Date(m.occurred_at).getTime() < since });
    found.movements = rows.filter((m) => new Date(m.occurred_at).getTime() >= since);
  }
  if (group === "people") {
    found.members = await api.list("/api/members");
    // Solo la administración ve las invitaciones: para el resto no hay ninguna que mostrar.
    found.invitations = await api.list("/api/invitations").catch((error) => {
      if (error instanceof ApiError && error.status === 403) return [];
      throw error;
    });
  }
  if (group === "org") {
    const [settings, plan, legalRequests, scheduledExports] = await Promise.all([
      api.request("GET", "/api/organization-settings"), api.request("GET", "/api/plan"), api.list("/api/legal-change-requests"), api.list("/api/scheduled-exports"),
    ]);
    Object.assign(found, { settings, plan, legalRequests, scheduledExports });
  }
  return found as Partial<RawData>;
}

function publish() {
  const { settings, ...adapted } = toWarehouseState(raw, {
    now: new Date(), defaultFloorConfig: config.defaultFloorConfig, organizationId: sessionConsumer.getSnapshot().activeOrgId,
  });
  emit({ ...snapshot, ...adapted, settings: { ...snapshot.settings, ...settings }, updatedAt: new Date().toISOString() });
}

// Pide los grupos en paralelo. Si la organización cambia mientras tanto, la respuesta es de otra y se descarta.
async function refresh(groups: readonly Group[]) {
  const started = sessionConsumer.epoch;
  // El stock apunta a productos, lotes y ubicaciones: se piden juntos para que el adaptador no encuentre referencias huérfanas.
  const wanted = groups.includes("stock") ? [...new Set<Group>([...groups, "catalog", "layout"])] : groups;
  const parts = await Promise.all(wanted.map(fetchGroup));
  if (started !== sessionConsumer.epoch) return;
  Object.assign(raw, ...parts);
  publish();
}

// --- Búsquedas en los datos en bruto ---

const need = <T>(row: T | undefined, what: string): T => {
  if (row === undefined) throw Error(`${what} no existe. Recarga la página.`);
  return row;
};
const warehouseByCode = (code: string) => need(raw.warehouses.find((w) => w.code === code), `El almacén ${code}`);
const productBySku = (sku: string) => need(raw.products.find((p) => p.sku === sku), `El artículo ${sku}`);
const locationAt = (warehouse: string, visible: string) =>
  need(raw.locations.find((l) => l.code === `${warehouse}-${visible}`), `La ubicación ${visible} de ${warehouse}`);
const dockId = (warehouseId: string, code: string) => raw.docks.find((d) => d.warehouse === warehouseId && d.code === code)?.uuid ?? null;
const warehouseOfLocation = (locationId: string) => raw.zones.find((z) => z.uuid === raw.locations.find((l) => l.uuid === locationId)?.zone)?.warehouse;
// La existencia con más unidades de un producto en un almacén (ubicación opcional).
const stockOf = (productId: string, warehouseId: string, locationId?: string) =>
  raw.stockItems
    .filter((s) => s.product === productId && warehouseOfLocation(s.location) === warehouseId && (!locationId || s.location === locationId))
    .reduce<RawData["stockItems"][number] | undefined>((a, b) => (!a || Number(b.on_hand) > Number(a.on_hand) ? b : a), undefined);
// Una línea de stock concreta: la ficha de inventario es del producto, la API trabaja con stock-items.
const stockItemAt = (warehouse: string, sku: string, location: string) => {
  const w = warehouseByCode(warehouse);
  return need(stockOf(productBySku(sku).uuid, w.uuid, locationAt(warehouse, location).uuid), `Las existencias de ${sku} en ${location}`);
};
const post = <T = unknown>(path: string, body?: unknown) => api.request<T>("POST", path, body ?? {});
// La API rechaza un ajuste sin justificación con un 400 en inglés: se pide antes, en español.
const justification = (note?: string) => {
  const text = note?.trim() ?? "";
  if (!text) throw Error("Indica el motivo del ajuste.");
  return text;
};
const newCode = (prefix: string) => `${prefix}-${crypto.randomUUID().slice(0, 8)}`;

export function canManageGeneralSettings(state: WarehouseState, auth = sessionConsumer.getSnapshot()) {
  const permission = auth.organizationPermissions?.[auth.activeOrgId];
  return auth.activeOrgId === state.legalProfile.organizationId
    && auth.organizations.some((org) => org.id === auth.activeOrgId && org.available)
    && permission?.manageGeneralSettings === true && !permission.readOnlySupport;
}

let analyticsRequest = 0;

type TransferDraft = { originWh: string; destWh: string; carrier: string; vehicleType: string; pickupDate: string };

export const warehouseConsumer = {
  getSnapshot: () => snapshot,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  // Publica un cambio local sin tocar la API: lo usan los tests para sembrar el estado.
  async mutate(change: (draft: WarehouseState) => void) {
    await Promise.resolve();
    const draft = structuredClone(snapshot);
    change(draft);
    draft.updatedAt = new Date().toISOString();
    emit(draft);
  },
  refresh,
  // Informes: su respuesta no entra en `raw`, así que no pasa por refresh. Solo vale la última petición.
  async loadAnalytics(days: number, warehouse?: string) {
    const started = sessionConsumer.epoch;
    const mine = ++analyticsRequest;
    const current = () => started === sessionConsumer.epoch && mine === analyticsRequest;
    // Se vacía al pedir: si no, se verían las cifras del periodo anterior como si fueran del nuevo.
    emit({ ...snapshot, analytics: null, analyticsLoading: true, analyticsError: null });
    try {
      const raw = await api.request<RawAnalytics>("GET", `/api/reports/analytics?days=${days}${warehouse ? `&warehouse=${warehouse}` : ""}`);
      if (current()) emit({ ...snapshot, analytics: toAnalytics(raw), analyticsLoading: false });
    } catch (error) {
      if (current()) emit({ ...snapshot, analyticsLoading: false, analyticsError: error instanceof Error ? error.message : "No se pudieron cargar los informes." });
    }
  },
  async load() {
    const started = sessionConsumer.epoch;
    emit({ ...snapshot, loading: true, error: null });
    try {
      await refresh(ALL_GROUPS);
      if (started === sessionConsumer.epoch) emit({ ...snapshot, loading: false });
    } catch (error) {
      if (started === sessionConsumer.epoch) emit({ ...snapshot, loading: false, error: error instanceof Error ? error.message : "No se pudieron cargar los datos." });
    }
  },

  // --- Operaciones: cada una llama a la API y vuelve a pedir solo lo que cambia ---

  async adjustItemStock(input: {
    warehouse: string;
    sku: string;
    itemName: string;
    qty: number;
    location: string;
    note: string;
  }) {
    const item = stockItemAt(input.warehouse, input.sku, input.location);
    await post("/api/stock-adjustments", { stock_item: item.uuid, delta: input.qty, reason: "OTHER", justification: justification(input.note) });
    await refresh(["stock", "movements"]);
  },

  // Cuatro pasos (categoría, producto, política y entrada) que la API no ofrece juntos: si uno falla, quedan hechos los anteriores.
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
    if (!Array.isArray(entries) || !entries.length) throw Error("Introduce una lista de artículos.");
    if (entries.some((entry) => typeof entry !== "object" || entry === null)) throw Error("Cada artículo debe ser un objeto.");
    // Todo se valida antes del primer POST: así un error previsible no deja la importación a medias.
    const seen = new Set<string>();
    const newSkus = new Set<string>();
    const checked = entries.map((entry, i) => {
      const row = `Artículo ${i + 1}`;
      if (typeof entry.sku !== "string" || !entry.sku.trim()) throw Error(`${row}: falta el SKU.`);
      if (typeof entry.loc !== "string") throw Error(`${row}: falta la ubicación.`);
      // El JSON puede traer las cantidades como texto ("5"): la API también las acepta así.
      const disp = Number(entry.disp), min = Number(entry.min);
      if (![disp, min].every((v) => Number.isFinite(v) && v >= 0)) throw Error(`${row}: las cantidades deben ser números de 0 o más.`);
      const warehouse = warehouseByCode(entry.warehouse);
      const location = locationAt(entry.warehouse, entry.loc.trim());
      const sku = entry.sku.trim();
      const key = `${warehouse.uuid}:${sku}`;
      if (seen.has(key)) throw Error(`El SKU ${sku} está repetido para ${entry.warehouse}.`);
      seen.add(key);
      const existing = raw.products.find((p) => p.sku === sku);
      if (existing && raw.stockPolicies.some((p) => p.product === existing.uuid && p.warehouse === warehouse.uuid))
        throw Error(`El SKU ${sku} ya existe en ${entry.warehouse}.`);
      // Nombre y categoría solo hacen falta si hay que crear el producto (la primera vez que sale su SKU).
      if (!existing && !newSkus.has(sku)) {
        if (typeof entry.name !== "string" || !entry.name.trim() || typeof entry.cat !== "string" || !entry.cat.trim())
          throw Error(`${row}: el SKU ${sku} es nuevo y necesita nombre y categoría.`);
        newSkus.add(sku);
      }
      return { entry, warehouse, location, sku, disp, min };
    });
    // X-Organization se lee en cada petición: si se cambia de organización a mitad, el resto iría a la nueva.
    const started = sessionConsumer.epoch;
    let done = 0;
    const checkOrganization = () => {
      if (started !== sessionConsumer.epoch)
        throw Error(`Has cambiado de organización: la importación se ha detenido tras ${done} artículo${done === 1 ? "" : "s"}.`);
    };
    // Antes de enviar y al volver: una respuesta de la organización anterior no debe entrar en `raw`.
    const step = async <T = unknown>(path: string, body: unknown) => {
      checkOrganization();
      const result = await post<T>(path, body);
      checkOrganization();
      return result;
    };
    try {
      for (const { entry, warehouse, location, sku, disp, min } of checked) {
        let product = raw.products.find((p) => p.sku === sku);
        if (!product) {
          const name = entry.cat.trim();
          const category = raw.categories.find((c) => c.name.toLowerCase() === name.toLowerCase())
            ?? await step<RawData["categories"][number]>("/api/categories", { name });
          if (!raw.categories.includes(category)) raw.categories.push(category);
          product = await step<RawData["products"][number]>("/api/products", {
            sku, name: entry.name.trim(), category: category.uuid, ...(entry.unitCost !== undefined && { unit_cost: entry.unitCost }),
          });
          raw.products.push(product);
        }
        await step("/api/stock-policies", { product: product.uuid, warehouse: warehouse.uuid, min_qty: min, max_qty: Math.max(min, disp) });
        if (disp > 0) await step("/api/stock-movements/entries", { warehouse: warehouse.uuid, sku, quantity: disp, location: location.uuid, reference: "Alta de artículo" });
        done++;
      }
    } finally {
      await refresh(["catalog", "stock", "movements"]);
    }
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
    if (input.type === "Ajuste") justification(input.note);
    const warehouse = warehouseByCode(input.warehouse);
    const reference = (input.note ?? "").slice(0, 60);
    if (input.type === "Recepción")
      await post("/api/stock-movements/entries", { warehouse: warehouse.uuid, sku: input.sku, quantity: input.qty, location: locationAt(input.warehouse, input.destination).uuid, reference });
    else if (input.type === "Expedición")
      await post("/api/stock-movements/exits", { warehouse: warehouse.uuid, sku: input.sku, quantity: Math.abs(input.qty), reference });
    else if (input.type === "Ajuste")
      await post("/api/stock-adjustments", { stock_item: stockItemAt(input.warehouse, input.sku, input.origin).uuid, delta: input.qty, reason: "OTHER", justification: justification(input.note) });
    else
      await post(`/api/stock-items/${stockItemAt(input.warehouse, input.sku, input.origin).uuid}/relocate`, { to_location: locationAt(input.warehouse, input.destination).uuid, quantity: Math.abs(input.qty) });
    await refresh(["stock", "movements"]);
  },

  async prioritizeFefo(scope: string) {
    await post("/api/lots/fefo", scope === "all" ? {} : { warehouse: warehouseByCode(scope).uuid });
    await refresh(["stock"]);
  },

  // Un lote puede estar en varios almacenes con el mismo id: el almacén dice cuál.
  async assignLotToPicking(lotId: string, warehouse: string) {
    await post(`/api/lots/${lotId}/assign`, { warehouse: warehouseByCode(warehouse).uuid });
    await refresh(["stock"]);
  },

  async releaseLotAssignment(assignmentId: string) {
    await post(`/api/lot-assignments/${assignmentId}/release`);
    await refresh(["stock"]);
  },

  // Un lote vigente se bloquea; uno ya bloqueado (o caducado) se retira.
  async blockOrWithdrawLotItem(lotId: string, warehouse: string) {
    const lot = need(snapshot.lots.find((l) => l.id === lotId && l.warehouse === warehouse), "El lote");
    await post(`/api/lots/${lotId}/${lot.status === "blocked" ? "withdraw" : "block"}`, { warehouse: warehouseByCode(warehouse).uuid });
    await refresh(["stock", "movements"]);
  },

  async toggleLocationLock(warehouse: string, location: string) {
    const target = locationAt(warehouse, location);
    await post(`/api/locations/${target.uuid}/${target.status === "BLOCKED" ? "unblock" : "block"}`, target.status === "BLOCKED" ? {} : { reason: "Bloqueo manual desde el mapa" });
    await refresh(["layout", "stock"]);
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
    const warehouse = warehouseByCode(input.warehouse);
    const product = productBySku(input.sku);
    const main = stockOf(product.uuid, warehouse.uuid);
    if (kind === "count") {
      // La API cuenta un pasillo entero, no un artículo: se cuenta el de su ubicación principal y las cantidades se registran después.
      const aisle = raw.locations.find((l) => l.uuid === main?.location)?.aisle;
      if (!aisle) throw Error("El artículo no tiene existencias en una ubicación con pasillo.");
      await post("/api/cycle-counts", { warehouse: warehouse.uuid, code: newCode("CT"), aisle });
      return refresh(["counts"]);
    }
    const name = (input.supplier ?? "").trim();
    const supplier = name ? raw.suppliers.find((s) => s.name.toLowerCase() === name.toLowerCase()) ?? await post<RawData["suppliers"][number]>("/api/suppliers", { name }) : undefined;
    await post("/api/receptions", {
      warehouse: warehouse.uuid, code: newCode("RC"), supplier: supplier?.uuid ?? null, dock: dockId(warehouse.uuid, input.dock ?? ""),
      expected_at: new Date(`${input.date}T00:00`).toISOString(), asn: input.asn ?? "", carrier: input.carrier ?? "",
      lines: [{ product: product.uuid, expected_qty: input.qty, putaway_location: main?.location ?? null }],
    });
    await refresh(["catalog", "receptions"]);
  },

  // Sin un recuento de la persona, se recibe lo esperado en la ubicación prevista de cada línea.
  async confirmReceipt(id: string) {
    const reception = need(raw.receptions.find((r) => r.uuid === id), "La recepción");
    const lines = reception.lines.map((line) => ({
      line: line.uuid, received_qty: line.expected_qty, lot_code: line.lot_code, expires_at: line.expires_at,
      putaway_location: need(line.putaway_location ?? stockOf(line.product, reception.warehouse)?.location, "La ubicación de destino"),
    }));
    await post(`/api/receptions/${id}/confirm`, { lines });
    await refresh(["receptions", "stock", "movements"]);
  },

  async reportReceiptIncident(id: string, reason: string) {
    await post(`/api/receptions/${id}/incident`, { reason: reason.trim() });
    await refresh(["receptions"]);
  },

  async launchPickingWave(scope: string) {
    const warehouses = scope === "all" ? raw.warehouses : [warehouseByCode(scope)];
    const waves = warehouses
      .map((w) => ({ warehouse: w.uuid, orders: raw.orders.filter((o) => o.warehouse === w.uuid && o.status === "PENDING").map((o) => o.uuid) }))
      .filter((wave) => wave.orders.length);
    if (!waves.length) throw Error("No hay expediciones pendientes para lanzar.");
    try {
      for (const wave of waves) await post("/api/orders/picking-waves", wave);
    } finally {
      await refresh(["orders", "stock"]);
    }
  },

  // Cada paso lleva el pedido al siguiente estado: pendiente, en picking, empaquetado y expedido.
  async advanceShipment(id: string) {
    const order = need(raw.orders.find((o) => o.uuid === id), "La expedición");
    if (order.status === "PENDING") await post("/api/orders/picking-waves", { warehouse: order.warehouse, orders: [id] });
    else if (order.status === "PICKING") {
      const lines = Object.fromEntries(raw.orderLines.filter((l) => l.order === id).map((l) => [l.uuid, l.quantity]));
      await post(`/api/orders/${id}/picking`, { lines });
      await post(`/api/orders/${id}/pack`);
    } else if (order.status === "PACKED") await post(`/api/orders/${id}/ship`);
    else throw Error("La orden no admite más avances.");
    await refresh(["orders", "stock", "movements"]);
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
    if (!/^\d{4}-\d{2}-\d{2}$/.test(input.pickupDate)) throw Error("Indica una fecha de recogida válida.");
    const origin = warehouseByCode(input.originWh);
    const destination = warehouseByCode(input.destWh);
    // Si el destino aún no tiene el SKU no hay ubicación sugerida, y la API exige una por línea.
    const targets = input.lines.map((l) => {
      if (!l.dest.trim()) throw Error(`Elige la ubicación de destino de ${l.sku} en ${input.destWh}.`);
      return locationAt(input.destWh, l.dest.trim()).uuid;
    });
    const created = await post<{ uuid: string }>("/api/transfers", {
      code: newCode("TR"), source_warehouse: origin.uuid, target_warehouse: destination.uuid,
      pickup_at: new Date(`${input.pickupDate}T00:00`).toISOString(), inbound_dock: dockId(destination.uuid, input.dock),
      carrier: input.carrier, vehicle_type: input.vehicleType, instructions: input.instructions,
      lines: input.lines.map((l, i) => ({ product: productBySku(l.sku).uuid, quantity: l.qty, target_location: targets[i] })),
    });
    try {
      // Confirmar reserva el stock de origen; si no hay existencias, el borrador no debe quedarse en el servidor.
      await post(`/api/transfers/${created.uuid}/confirm`);
    } catch (error) {
      await api.request("DELETE", `/api/transfers/${created.uuid}`).catch(() => undefined);
      throw error;
    } finally {
      await refresh(["transfers", "stock"]);
    }
  },

  // En preparación se confirma (reserva), sin recoger se recoge y en tránsito se recibe.
  async advanceTransferOrder(id: string) {
    const transfer = need(raw.transfers.find((t) => t.uuid === id), "El traspaso");
    const step = { DRAFT: "confirm", CONFIRMED: "pick-up", IN_TRANSIT: "receive" }[transfer.status as string];
    if (!step) throw Error("El traspaso no admite esta transición.");
    await post(`/api/transfers/${id}/${step}`);
    await refresh(["transfers", "stock", "movements"]);
  },

  async approveCycleCount(id: string) {
    await post(`/api/cycle-counts/${id}/approve`);
    await refresh(["counts", "stock", "movements"]);
  },

  async requestRecount(id: string) {
    await post(`/api/cycle-counts/${id}/reject`, { reason: "Segundo conteo solicitado" });
    await refresh(["counts"]);
  },

  // Las cantidades van por uuid de línea: la API pide una por línea y un lote puede repetirse en una ubicación.
  async submitCycleCount(id: string, quantities: Record<string, number>) {
    const count = need(raw.counts.find((c) => c.uuid === id), "El recuento");
    const lines = Object.fromEntries(count.lines.map((line) => {
      const qty = quantities[line.uuid];
      if (!Number.isInteger(qty) || qty < 0) throw Error("Comprueba las cantidades.");
      return [line.uuid, qty];
    }));
    await post(`/api/cycle-counts/${id}/submit`, { quantities: lines });
    await refresh(["counts"]);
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

  // Solo se envían los almacenes cuyo rol cambia.
  async updatePersonRoles(id: string, warehouseRoles: string[]) {
    const person = need(snapshot.people.find((p) => p.id === id), "La persona");
    try {
      for (const [index, label] of warehouseRoles.entries()) {
        if (label === person.wh[index]) continue;
        await api.request("PUT", `/api/members/${id}/warehouses/${raw.warehouses[index].uuid}`, { role: config.roleFromLabel[label] });
      }
    } finally {
      await refresh(["people"]);
    }
  },

  async invitePerson(email: string, role: string) {
    await post("/api/invitations", { email: email.trim(), role: config.roleFromLabel[role], grants: [] });
    await refresh(["people", "org"]);
  },

  async saveGeneralSettings(input: { organizationId: string; expectedVersion: number; settings: EditableGeneralSettings }) {
    const next = validateGeneralSettings(input.settings, snapshot.pickingMethods.map((method) => method.value));
    const { fiscalAddress: address } = next;
    // La razón social y el NIF no se envían: solo cambian con una solicitud que resuelve el staff.
    await api.request("PUT", "/api/organization-settings", {
      version: input.expectedVersion, trade_name: next.name, fiscal_address: address.line1, address_line2: address.line2, postal_code: address.postalCode,
      city: address.city, province: config.provinceToApi(address.provinceCode), billing_email: next.billingEmail, billing_contact_name: next.billingContactName,
      privacy_email: next.privacyContactEmail, cutoff_time: next.cutoff, picking_policy: next.picking,
    });
    await refresh(["org"]);
  },

  async requestLegalChange(input: { organizationId: string; expectedVersion: number; kind: "identity" | "privacy"; reason: string; proposedIdentity?: { legalName: string; taxId: string } }) {
    if (input.kind !== "identity" && input.kind !== "privacy") throw Error("Tipo de solicitud no admitido.");
    const reason = validateRequestReason(input.reason);
    const identity = input.kind === "identity" && input.proposedIdentity ? validateFiscalIdentity(input.proposedIdentity) : undefined;
    await post("/api/legal-change-requests", {
      kind: input.kind === "identity" ? "IDENTITY" : "PRIVACY", reason, proposed: identity ? { legal_name: identity.legalName, tax_id: identity.taxId } : {},
    });
    await refresh(["org"]);
  },

  // `locs` ya no existe: las ubicaciones salen de las que tiene el almacén.
  async saveWarehouse(input: { code: string; name: string; city: string; editingId?: string }) {
    const name = input.name.trim();
    const city = input.city.trim();
    if (input.editingId) await api.request("PATCH", `/api/warehouses/${input.editingId}`, { name, city });
    else await post("/api/warehouses", { code: input.code.trim().toUpperCase(), name, city, color_index: raw.warehouses.length % 4 });
    await refresh(["layout", "org"]);
  },

  async toggleWarehouseStatus(id: string) {
    const warehouse = need(raw.warehouses.find((w) => w.uuid === id), "El almacén");
    await api.request("PATCH", `/api/warehouses/${id}`, { is_active: !warehouse.is_active });
    await refresh(["layout", "org"]);
  },

  async toggleScheduledExport(id: string) {
    const scheduled = need(raw.scheduledExports.find((e) => e.uuid === id), "La exportación");
    await api.request("PATCH", `/api/scheduled-exports/${id}`, { enabled: !scheduled.enabled });
    await refresh(["org"]);
  },

  async uploadProductImage(productId: string, file: Blob) {
    await api.upload(`/api/products/${productId}/image`, file);
    await refresh(["catalog"]);
  },
};

// Al cambiar de organización no debe quedar nada de la anterior: se vacía y se vuelve a cargar.
let activeOrg = sessionConsumer.getSnapshot().activeOrgId;
sessionConsumer.subscribe(() => {
  const next = sessionConsumer.getSnapshot().activeOrgId;
  if (next === activeOrg) return;
  activeOrg = next;
  Object.assign(raw, emptyRaw());
  emit(emptyState());
  if (next) void warehouseConsumer.load();
});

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
