import type {
  Analytics, CountStatus, FloorConfig, InventoryItem, LotRecord, LotStatus, MovementRecord, MovementType,
  ReceiptStatus, SessionState, ShipmentStatus, TransferRecord,
} from "../types";
import { brand, provinceFromApi } from "./config";
import type { GeneralSettings, LegalProfileState } from "./legal";
import type { WarehouseState } from "./warehouse";

// Filas de la API tal como llegan (decimales como texto, relaciones por uuid), solo con los campos que se usan.
type Id = string;
type Dec = string;
export interface RawData {
  warehouses: { uuid: Id; code: string; name: string; city: string; color_index: number; is_active: boolean; layout: Record<string, unknown>; expiry_warning_days: number; expiry_critical_days: number }[];
  zones: { uuid: Id; warehouse: Id; name: string }[];
  locations: { uuid: Id; zone: Id; code: string; aisle: string; status: "AVAILABLE" | "BLOCKED" }[];
  docks: { uuid: Id; warehouse: Id; code: string; direction: "INBOUND" | "OUTBOUND" }[];
  categories: { uuid: Id; name: string }[];
  suppliers: { uuid: Id; name: string }[];
  products: { uuid: Id; sku: string; ean: string; name: string; category: Id | null; supplier: Id | null; abc_class: "A" | "B" | "C"; unit_cost: Dec | null; units_per_pallet: number | null; unit_weight_kg: Dec | null; image_url: string | null }[];
  lots: { uuid: Id; product: Id; lot_code: string; expires_at: string | null; supplier: Id | null; cold_chain: boolean }[];
  stockItems: { uuid: Id; location: Id; product: Id; lot: Id | null; on_hand: Dec; reserved: Dec; available: Dec; status: "AVAILABLE" | "QC_HOLD" | "BLOCKED" }[];
  stockPolicies: { product: Id; warehouse: Id; min_qty: Dec; max_qty: Dec }[];
  movements: { uuid: Id; warehouse: Id; movement_type: string; product: Id; lot: Id | null; from_location: Id | null; to_location: Id | null; quantity: Dec; actor: Id | null; occurred_at: string; reference: string; justification: string }[];
  lotAssignments: { uuid: Id; lot: Id; warehouse: Id; released_at: string | null }[];
  orders: { uuid: Id; warehouse: Id; code: string; status: "PENDING" | "PICKING" | "PACKED" | "SHIPPED" | "CANCELLED"; cutoff_at: string; destination_address: string; customer: string; carrier: string; service: string; notes: string; dock: Id | null }[];
  orderLines: { uuid: Id; order: Id; product: Id; quantity: Dec; weight_kg: Dec }[];
  receptions: { uuid: Id; warehouse: Id; code: string; supplier: Id | null; dock: Id | null; expected_at: string; status: "EXPECTED" | "RECEIVED" | "INCIDENT"; incident_reason: string; asn: string; carrier: string; received_by: Id | null; lines: { uuid: Id; product: Id; expected_qty: Dec; received_qty: Dec; lot_code: string; expires_at: string | null; putaway_location: Id | null }[] }[];
  counts: { uuid: Id; warehouse: Id; code: string; zone: Id | null; aisle: string; status: "OPEN" | "PENDING_APPROVAL" | "APPROVED" | "REJECTED"; counted_by: Id | null; created_at: string; lines: { uuid: Id; location: Id; product: Id; expected_qty: Dec; counted_qty: Dec | null }[] }[];
  transfers: { uuid: Id; code: string; source_warehouse: Id; target_warehouse: Id; status: "DRAFT" | "CONFIRMED" | "IN_TRANSIT" | "RECEIVED" | "CANCELLED"; pickup_at: string | null; inbound_dock: Id | null; carrier: string; vehicle_type: string; instructions: string; created_by: Id | null; lines: { product: Id; quantity: Dec; target_location: Id | null }[] }[];
  members: { uuid: Id; user: { uuid: Id; username: string; email: string; first_name: string; last_name: string }; role: "ADMINISTRATOR" | "MANAGER" | "OPERATOR" | "VIEWER"; job_title: string; last_access_at: string | null; warehouses: { uuid: Id; role: string }[] }[];
  invitations: { uuid: Id; email: string; role: string; grants: { warehouse: Id; role: string }[]; status: "PENDING" | "ACCEPTED" | "REJECTED" | "REVOKED"; expires_at: string }[];
  settings: {
    trade_name: string; legal_name: string; tax_id: string; fiscal_address: string; address_line2: string; postal_code: string; city: string; province: string;
    billing_email: string; privacy_email: string; billing_contact_name: string; country_code: string; cutoff_time: string; picking_policy: "FEFO" | "FIFO"; version: number;
  };
  legalRequests: { uuid: Id; kind: "IDENTITY" | "PRIVACY"; reason: string; proposed: { legal_name?: string; tax_id?: string }; status: "PENDING" | "APPROVED" | "REJECTED"; created_at: string }[];
  scheduledExports: { uuid: Id; name: string; frequency: "DAILY" | "WEEKLY" | "MONTHLY"; enabled: boolean }[];
  plan: { plan: "BASIC" | "PROFESSIONAL" | "ENTERPRISE"; status: string; price: number; max_warehouses: number; max_people: number; people: number };
}

export interface AdapterConfig { now: Date; defaultFloorConfig: FloorConfig; organizationId: string }
// Todo lo que sale de la API salvo los ajustes: estos solo cubren parte de `settings`, y el resto lo conserva el store.
export type AdaptedState = Omit<Partial<WarehouseState>, "settings"> & { settings: GeneralSettings };

const n = Number;
const by = <T>(rows: T[], key: (row: T) => string | null) => new Map(rows.map((row) => [key(row), row]));
const sum = <T>(rows: T[], f: (row: T) => number) => rows.reduce((total, row) => total + f(row), 0);
const group = <T>(rows: T[], key: (row: T) => string) => {
  const groups = new Map<string, T[]>();
  for (const row of rows) groups.set(key(row), [...(groups.get(key(row)) ?? []), row]);
  return groups;
};

const movementTypes: Record<string, MovementType> = {
  ENTRY: "Recepción", EXIT: "Expedición", TRANSFER_OUT: "Traspaso", TRANSFER_IN: "Traspaso",
  ADJUSTMENT: "Ajuste", COUNT_CORRECTION: "Ajuste", RELOCATION: "Reubicación",
};
const receptionStatuses: Record<string, ReceiptStatus> = { EXPECTED: "Programada", RECEIVED: "Confirmada", INCIDENT: "Incidencia" };
const countStatuses: Record<string, CountStatus> = { OPEN: "En curso", PENDING_APPROVAL: "Pendiente de aprobar", APPROVED: "Aprobado" };
const transferStatuses: Record<string, TransferRecord["status"]> = { DRAFT: "En preparación", CONFIRMED: "Sin recoger", IN_TRANSIT: "En tránsito", RECEIVED: "Recibido" };
const orderStatuses: Record<string, ShipmentStatus> = { PENDING: "Pendiente", PICKING: "En picking", PACKED: "Empaquetado", SHIPPED: "Expedido" };
const roleLabels = { ADMINISTRATOR: "Administración", MANAGER: "Responsable", OPERATOR: "Operario", VIEWER: "Solo consulta", NONE: "Sin acceso" } as Record<string, string>;
const planNames = { BASIC: "Plan Básico", PROFESSIONAL: "Plan Profesional", ENTERPRISE: "Plan Empresa" };
const planStatuses: Record<string, string> = { TRIAL: "Prueba gratuita", ACTIVE: "Al corriente de pago", PAYMENT_FAILED: "Pago pendiente", SUSPENDED: "Suspendida", CLOSED: "Cerrada" };
const frequencies = { DAILY: "Diaria", WEEKLY: "Semanal", MONTHLY: "Mensual" };

const clock = (iso: string) => new Date(iso).toLocaleTimeString("es-ES", { hour: "2-digit", minute: "2-digit" });
const calendar = (date: Date, year = false) =>
  date.toLocaleDateString("es-ES", { day: "numeric", month: "short", ...(year && { year: "numeric" }) }).replace(".", "");

export interface RawAnalytics {
  days: number; since: string; rotation_days: number | null;
  abc: { abc_class: string; products: number; exit_lines: number; exit_lines_pct: number; locations: number; count_accuracy_pct: number | null }[];
  shrinkage: { reason: string; warehouse: string; incidents: number; units: Dec; value: Dec }[];
  warehouses: { uuid: Id; reception_delay_minutes: number | null; orders_shipped: number; shipped_per_day: number }[];
}

export const toAnalytics = (raw: RawAnalytics): Analytics => ({
  days: raw.days,
  rotationDays: raw.rotation_days,
  abc: raw.abc.map((r) => ({ cls: r.abc_class, products: r.products, exitLinesPct: r.exit_lines_pct, locations: r.locations, accuracyPct: r.count_accuracy_pct })),
  shrinkage: raw.shrinkage.map((r) => ({ ...r, units: Number(r.units), value: Number(r.value) })),
  warehouses: Object.fromEntries(raw.warehouses.map((w) => [w.uuid, { receptionDelayMinutes: w.reception_delay_minutes, shipped: w.orders_shipped, shippedPerDay: w.shipped_per_day }])),
});

// Los pallets de una línea son los que hacen falta para su cantidad; sin dato de palé no se cuentan.
const pallets = (quantity: number, perPallet: number | null) => (perPallet ? Math.ceil(quantity / perPallet) : 0);

// El código de una ubicación se guarda como <ALMACÉN>-<visible>. La API solo exige que sea único en su almacén;
// el prefijo se mantiene para que las etiquetas digan de qué almacén son.
export const visibleCode = (code: string, warehouseCode: string) =>
  code.startsWith(`${warehouseCode}-`) ? code.slice(warehouseCode.length + 1) : code;

export function toWarehouseState(raw: RawData, { now, defaultFloorConfig, organizationId }: AdapterConfig): AdaptedState {
  const warehouseById = by(raw.warehouses, (w) => w.uuid);
  const zoneById = by(raw.zones, (z) => z.uuid);
  const locationById = by(raw.locations, (l) => l.uuid);
  const dockById = by(raw.docks, (d) => d.uuid);
  const productById = by(raw.products, (p) => p.uuid);
  const lotById = by(raw.lots, (l) => l.uuid);
  const categoryById = by(raw.categories, (c) => c.uuid);
  const supplierById = by(raw.suppliers, (s) => s.uuid);
  const memberByUser = by(raw.members, (m) => m.user.uuid);

  const whCode = (id: Id | null) => warehouseById.get(id)?.code ?? "";
  const dockCode = (id: Id | null) => dockById.get(id)?.code ?? "";
  const warehouseOf = (locationId: Id) => zoneById.get(locationById.get(locationId)?.zone ?? null)?.warehouse ?? "";
  // La interfaz solo muestra la parte visible.
  const locCode = (id: Id | null) => {
    const location = locationById.get(id);
    return location ? visibleCode(location.code, whCode(warehouseOf(location.uuid))) : "";
  };
  const person = (userId: Id | null) => {
    const u = memberByUser.get(userId)?.user;
    return u ? `${u.first_name} ${u.last_name}`.trim() || u.email || u.username : "";
  };
  const day = (iso: string) => {
    const d = new Date(iso);
    return d.toDateString() === now.toDateString() ? `Hoy, ${calendar(d)}` : calendar(d);
  };
  const when = (iso: string) => `${day(iso).split(",")[0]}, ${clock(iso)}`;
  const blocked = (row: RawData["stockItems"][number]) => row.status === "BLOCKED" || locationById.get(row.location)?.status === "BLOCKED";
  // La ubicación con más unidades de un grupo de stock.
  const mainLocation = (rows: RawData["stockItems"]) => rows.reduce((a, b) => (n(b.on_hand) > n(a.on_hand) ? b : a));

  // Lo que está a cero se descarta para las ubicaciones, pero no para decidir si un producto está agotado.
  const stockByPair = group(raw.stockItems, (s) => `${s.product}|${warehouseOf(s.location)}`);
  const policyByPair = by(raw.stockPolicies, (p) => `${p.product}|${p.warehouse}`);
  const pairs = new Set([...stockByPair.keys(), ...(policyByPair.keys() as Iterable<string>)]);

  const items = [...pairs].map((pair) => {
    const [productId, warehouseId] = pair.split("|");
    const product = productById.get(productId)!;
    const rows = stockByPair.get(pair) ?? [];
    const held = rows.filter((r) => n(r.on_hand) > 0);
    const policy = policyByPair.get(pair);
    const disp = sum(rows, (r) => n(r.available));
    const min = n(policy?.min_qty ?? 0);
    const st: InventoryItem["st"] = held.length > 0 && held.every(blocked) ? "blocked" : disp === 0 ? "out" : disp < min ? "low" : "ok";
    return {
      id: product.uuid, sku: product.sku, name: product.name, cat: categoryById.get(product.category)?.name ?? "",
      loc: held.length ? locCode(mainLocation(held).location) : "", more: Math.max(0, new Set(held.map((r) => r.location)).size - 1),
      disp, res: sum(rows, (r) => n(r.reserved)), min, max: n(policy?.max_qty ?? 0), st, o: [0, 0, 0] as [number, number, number],
      ean: product.ean, ...(product.unit_cost !== null && { unitCost: n(product.unit_cost) }),
      ...(product.image_url && { imageUrl: product.image_url }), warehouse: whCode(warehouseId),
    };
  });

  const holds = by(raw.lotAssignments.filter((a) => !a.released_at), (a) => `${a.lot}|${a.warehouse}`);
  const firstEntry = (lotId: Id, warehouseId: Id) =>
    raw.movements.filter((m) => m.lot === lotId && m.warehouse === warehouseId && m.movement_type === "ENTRY").map((m) => m.occurred_at).sort()[0];
  const lots = [...group(raw.stockItems.filter((s) => s.lot && n(s.on_hand) > 0), (s) => `${s.lot}|${warehouseOf(s.location)}`)].map(([pair, rows]) => {
    const [lotId, warehouseId] = pair.split("|");
    const lot = lotById.get(lotId)!;
    const product = productById.get(lot.product)!;
    const warehouse = warehouseById.get(warehouseId)!;
    const main = mainLocation(rows);
    const expiry = lot.expires_at ? new Date(`${lot.expires_at.slice(0, 10)}T00:00:00`) : null;
    const today = new Date(now);
    today.setHours(0, 0, 0, 0);
    // Sin caducidad el lote nunca caduca: un número grande evita un Infinity que no sobrevive al JSON.
    const daysLeft = expiry ? Math.round((expiry.getTime() - today.getTime()) / 86400000) : 99999;
    const status: LotStatus = rows.every(blocked) || daysLeft < 0 ? "blocked"
      : daysLeft <= warehouse.expiry_critical_days ? "urgent" : daysLeft <= warehouse.expiry_warning_days ? "warning" : "ok";
    const received = firstEntry(lotId, warehouseId);
    return {
      id: lot.uuid, lot: lot.lot_code, sku: product.sku, itemName: product.name, category: categoryById.get(product.category)?.name ?? "",
      warehouse: warehouse.code, zone: zoneById.get(locationById.get(main.location)?.zone ?? null)?.name ?? "", location: locCode(main.location),
      qty: sum(rows, (r) => n(r.on_hand)), reserved: sum(rows, (r) => n(r.reserved)),
      receivedDate: received ? calendar(new Date(received), true) : "", expiryDate: expiry ? calendar(expiry, true) : "", daysLeft, status,
      supplier: supplierById.get(lot.supplier ?? product.supplier)?.name ?? "", coldChain: lot.cold_chain,
      ...(holds.has(pair) && { assignmentId: holds.get(pair)!.uuid }),
    } satisfies LotRecord;
  });

  const movements = raw.movements.map((m): MovementRecord => ({
    id: m.uuid, time: clock(m.occurred_at), date: day(m.occurred_at),
    warehouse: whCode(m.warehouse), type: movementTypes[m.movement_type], sku: productById.get(m.product)?.sku ?? "", itemName: productById.get(m.product)?.name ?? "",
    qty: n(m.quantity), origin: locCode(m.from_location), destination: locCode(m.to_location), operator: person(m.actor), reference: m.reference,
    ...(m.lot && { lot: lotById.get(m.lot)?.lot_code }), ...(m.justification && { note: m.justification }),
  }));

  // shortcut: los documentos cancelados o rechazados se ocultan (D4); si hacen falta, añadirles estado y pestaña.
  const orders = raw.orders.filter((o) => o.status !== "CANCELLED");
  const linesByOrder = group(raw.orderLines, (l) => l.order);
  const shipments = orders.map((o) => {
    const lines = linesByOrder.get(o.uuid) ?? [];
    const late = (o.status === "PENDING" || o.status === "PICKING") && new Date(o.cutoff_at) < now;
    return {
      id: o.uuid, code: o.code, customer: o.customer, destinationCity: o.destination_address, warehouse: whCode(o.warehouse), dock: dockCode(o.dock),
      carrier: o.carrier, cutoff: clock(o.cutoff_at), status: late ? "Con retraso" : orderStatuses[o.status], linesCount: lines.length,
      units: sum(lines, (l) => n(l.quantity)), pallets: sum(lines, (l) => pallets(n(l.quantity), productById.get(l.product)?.units_per_pallet ?? null)),
      weightKg: sum(lines, (l) => n(l.weight_kg)), operator: "", service: o.service, ...(o.notes && { notes: o.notes }),
    } satisfies Partial<WarehouseState["shipments"][number]> & { status: ShipmentStatus };
  });
  const shipmentLines = Object.fromEntries(orders.map((o) => [o.code, (linesByOrder.get(o.uuid) ?? []).map((l) => ({ sku: productById.get(l.product)?.sku ?? "", qty: n(l.quantity) }))]));

  const receipts = raw.receptions.map((r) => {
    return {
      id: r.uuid, code: r.code, supplier: supplierById.get(r.supplier)?.name ?? "", warehouse: whCode(r.warehouse), dock: dockCode(r.dock), eta: when(r.expected_at),
      status: receptionStatuses[r.status], linesReceived: r.lines.filter((l) => n(l.received_qty) > 0).length, linesExpected: r.lines.length,
      unitsReceived: sum(r.lines, (l) => n(l.received_qty)), unitsExpected: sum(r.lines, (l) => n(l.expected_qty)), operator: person(r.received_by), asn: r.asn, carrier: r.carrier,
      ...(r.incident_reason && { notes: r.incident_reason }),
      lines: r.lines.map((l) => ({ sku: productById.get(l.product)?.sku ?? "", name: productById.get(l.product)?.name ?? "", expected: n(l.expected_qty), received: n(l.received_qty), destLoc: locCode(l.putaway_location) })),
    };
  });

  const cycleCounts = raw.counts.filter((c) => c.status !== "REJECTED").map((c) => {
    const counted = c.lines.filter((l) => l.counted_qty !== null);
    // Un recuento abierto aún no tiene diferencias: se ofrecen todas sus líneas para poder contarlas.
    const off = c.status === "OPEN" ? c.lines : counted.filter((l) => n(l.counted_qty) !== n(l.expected_qty));
    return {
      id: c.uuid, code: c.code, warehouse: whCode(c.warehouse), zone: zoneById.get(c.zone)?.name ?? "Todo el almacén", scope: c.aisle ? `Pasillo ${c.aisle}` : "Zona completa",
      status: countStatuses[c.status], operator: person(c.counted_by), startedAt: when(c.created_at),
      locationsTotal: new Set(c.lines.map((l) => l.location)).size, locationsCounted: new Set(counted.map((l) => l.location)).size,
      netDiff: sum(counted, (l) => n(l.counted_qty) - n(l.expected_qty)),
      discrepancies: off.map((l) => ({
        id: l.uuid, sku: productById.get(l.product)?.sku ?? "", name: productById.get(l.product)?.name ?? "", location: locCode(l.location),
        expected: n(l.expected_qty), counted: n(l.counted_qty ?? l.expected_qty), diff: n(l.counted_qty ?? l.expected_qty) - n(l.expected_qty),
      })),
    };
  });

  const transfersList = raw.transfers.filter((t) => t.status !== "CANCELLED").map((t): TransferRecord => ({
    id: t.uuid, code: t.code, origin: whCode(t.source_warehouse), destination: whCode(t.target_warehouse), status: transferStatuses[t.status],
    scheduledDate: t.pickup_at ? when(t.pickup_at) : "", carrier: t.carrier, dock: dockCode(t.inbound_dock), vehicleType: t.vehicle_type, instructions: t.instructions,
    pallets: sum(t.lines, (l) => pallets(n(l.quantity), productById.get(l.product)?.units_per_pallet ?? null)), units: sum(t.lines, (l) => n(l.quantity)),
    linesCount: t.lines.length, createdBy: person(t.created_by),
    lines: t.lines.map((l) => ({ sku: productById.get(l.product)?.sku ?? "", qty: n(l.quantity), location: locCode(l.target_location) })),
  }));

  const orderCounts = (warehouseId: Id) => {
    const mine = raw.orders.filter((o) => o.warehouse === warehouseId);
    return (status: string) => mine.filter((o) => o.status === status).length;
  };
  const warehouses = raw.warehouses.map((w) => {
    const count = orderCounts(w.uuid);
    const locations = raw.locations.filter((l) => zoneById.get(l.zone)?.warehouse === w.uuid);
    const used = new Set(raw.stockItems.filter((s) => n(s.on_hand) > 0 && warehouseOf(s.location) === w.uuid).map((s) => s.location));
    const mine = items.filter((i) => i.warehouse === w.code);
    const mineReceptions = raw.receptions.filter((r) => r.warehouse === w.uuid);
    return {
      id: w.uuid, code: w.code, n: w.color_index + 1, name: w.name, city: w.city, locs: `${locations.length} ubicaciones`,
      occ: locations.length ? Math.round((used.size / locations.length) * 100) : 0, shipped: count("SHIPPED"), packed: count("PACKED"), picking: count("PICKING"), pending: count("PENDING"),
      late: shipments.filter((s) => s.warehouse === w.code && s.status === "Con retraso").length,
      rec: `${mineReceptions.filter((r) => r.status === "RECEIVED").length} de ${mineReceptions.length}`,
      low: mine.filter((i) => i.st === "low").length, out: mine.filter((i) => i.st === "out").length, active: w.is_active,
    };
  });

  const floorConfigByWarehouse = Object.fromEntries(raw.warehouses.map((w) => [w.code, {
    ...defaultFloorConfig, ...w.layout,
    inboundDocks: raw.docks.filter((d) => d.warehouse === w.uuid && d.direction === "INBOUND").map((d) => d.code),
    outboundDocks: raw.docks.filter((d) => d.warehouse === w.uuid && d.direction === "OUTBOUND").map((d) => d.code),
  } as FloorConfig]));

  const people = [
    ...raw.members.map((m) => ({
      id: m.uuid, name: `${m.user.first_name} ${m.user.last_name}`.trim() || m.user.email || m.user.username, job: m.job_title, role: roleLabels[m.role],
      wh: raw.warehouses.map((w) => roleLabels[m.warehouses.find((r) => r.uuid === w.uuid)?.role ?? "NONE"]),
      last: m.last_access_at ? when(m.last_access_at) : "Nunca",
    })),
    // Una invitación viva cuenta en el plan igual que una persona: se lista hasta que la acepten.
    ...raw.invitations.filter((i) => i.status === "PENDING" && new Date(i.expires_at) > now).map((i) => ({
      id: i.uuid, name: i.email, job: "Invitación pendiente", role: roleLabels[i.role],
      wh: raw.warehouses.map((w) => roleLabels[i.grants.find((g) => g.warehouse === w.uuid)?.role ?? "NONE"]), last: "Pendiente",
    })),
  ];

  const s = raw.settings;
  const settings: GeneralSettings = {
    name: s.trade_name, legalName: s.legal_name, taxId: s.tax_id,
    fiscalAddress: { line1: s.fiscal_address, line2: s.address_line2, postalCode: s.postal_code, city: s.city, provinceCode: provinceFromApi(s.province), countryCode: s.country_code },
    billingEmail: s.billing_email, billingContactName: s.billing_contact_name, privacyContactEmail: s.privacy_email,
    cutoff: s.cutoff_time.slice(0, 5), picking: s.picking_policy, fefo: s.picking_policy === "FEFO",
  };
  // shortcut: la API no guarda la verificación de la identidad; con NIF puesto por el staff se da por verificada.
  const legalProfile: LegalProfileState = {
    organizationId, version: s.version, effectiveAt: null, verification: s.tax_id ? "verified" : "pending", pendingBillingEmail: null, legacyAddress: null,
    requests: raw.legalRequests.filter((r) => r.status === "PENDING").map((r) => ({
      id: r.uuid, kind: r.kind === "IDENTITY" ? "identity" : "privacy", status: "pending", organizationId, actor: "", createdAt: r.created_at, reason: r.reason,
      ...(r.proposed.legal_name && r.proposed.tax_id && { proposedIdentity: { legalName: r.proposed.legal_name, taxId: r.proposed.tax_id } }),
    })),
    history: [],
  };
  // El catálogo de los traspasos: solo los productos con palé y peso, que son los datos que pide una línea.
  const transferSeed = raw.products.filter((p) => p.units_per_pallet && p.unit_weight_kg).map((p) => ({
    sku: p.sku, name: p.name, avail: 0, min: 0, qty: 0, dest: "", pallet: p.units_per_pallet!, kg: n(p.unit_weight_kg),
  }));

  const { plan } = raw;
  return {
    warehouses, items, lots, movements, shipments, shipmentLines, receipts, cycleCounts, transfersList, people, floorConfigByWarehouse, settings, legalProfile, transferSeed,
    blockedLocations: raw.locations.filter((l) => l.status === "BLOCKED").map((l) => `${whCode(warehouseOf(l.uuid))}:${locCode(l.uuid)}`),
    abcClassBySku: Object.fromEntries(raw.products.map((p) => [p.sku, p.abc_class])),
    planSummary: {
      name: planNames[plan.plan],
      description: `Hasta ${plan.max_warehouses} ${plan.max_warehouses === 1 ? "almacén" : "almacenes"} y ${plan.max_people} personas · ${plan.price} €/mes`,
      status: planStatuses[plan.status] ?? plan.status, maxWarehouses: plan.max_warehouses, maxPeople: plan.max_people, activePeopleCount: plan.people,
    },
    scheduledExports: raw.scheduledExports.map((e) => ({ id: e.uuid, title: e.name, schedule: frequencies[e.frequency], format: "CSV", active: e.enabled })),
  };
}

// Lo que usa la sesión de GET /api/me.
type RawBrief = { uuid: Id; name: string; logo_url: string | null };
export interface MeRaw {
  uuid: Id; username: string; email: string; first_name: string; last_name: string;
  last_organization: Id | null;
  memberships: { uuid: Id; role: string; organization: RawBrief; warehouses: { code: string }[] }[];
  pending_invitations: { uuid: Id; organization: RawBrief; role: string }[];
}

// Organización activa: la guardada si aún existe, si no la última usada y si no la primera.
export function toSessionState(me: MeRaw, storedOrgId: string | null): SessionState {
  const ids = me.memberships.map((m) => m.organization.uuid);
  const activeOrgId = [storedOrgId, me.last_organization, ids[0]].find((id) => id && ids.includes(id)) ?? "";
  const active = me.memberships.find((m) => m.organization.uuid === activeOrgId);
  // Sin nombre en Cognito, el username es el sub: el correo se entiende mejor.
  const name = `${me.first_name} ${me.last_name}`.trim() || me.email;
  const role = active ? roleLabels[active.role] : "";
  return {
    organizations: me.memberships.map((m) => ({
      id: m.organization.uuid, name: m.organization.name, role: roleLabels[m.role], warehouses: m.warehouses.map((w) => w.code), available: true,
    })),
    organizationPermissions: Object.fromEntries(me.memberships.map((m) => [
      m.organization.uuid, { manageGeneralSettings: m.role === "ADMINISTRATOR", readOnlySupport: false },
    ])),
    user: { firstName: me.first_name, lastName: me.last_name, name, email: me.email, role, shortRole: role },
    activeOrgId,
    brand: { ...brand, logo: active?.organization.logo_url ?? undefined },
    invitations: me.pending_invitations.map((i) => ({ id: i.uuid, organization: i.organization.name, role: roleLabels[i.role] })),
    loaded: true,
  };
}
