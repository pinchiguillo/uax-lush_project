import { describe, expect, it } from "vitest";
import { defaultFloorConfig } from "./config";
import { toAnalytics, toSessionState, toWarehouseState, type MeRaw, type RawAnalytics, type RawData } from "./adapters";

const now = new Date(2026, 2, 10, 12, 0);
// Instante relativo a «ahora», en horas.
const at = (hours: number) => new Date(now.getTime() + hours * 3600000).toISOString();
const day = (days: number) => at(days * 24).slice(0, 10);

const user = { uuid: "u1", username: "lucia", email: "l@x.es", first_name: "Lucía", last_name: "Martín" };
const base = (): RawData => ({
  warehouses: [{ uuid: "w1", code: "MAD-01", name: "Coslada", city: "Madrid", color_index: 0, is_active: true, layout: { aislesCount: 9 }, expiry_warning_days: 30, expiry_critical_days: 7 }],
  zones: [{ uuid: "z1", warehouse: "w1", name: "Almacenaje" }],
  locations: [
    { uuid: "l1", zone: "z1", code: "MAD-01-A01-1", aisle: "A01", status: "AVAILABLE" },
    { uuid: "l2", zone: "z1", code: "MAD-01-A01-2", aisle: "A01", status: "AVAILABLE" },
    { uuid: "l3", zone: "z1", code: "MAD-01-A02-1", aisle: "A02", status: "BLOCKED" },
  ],
  docks: [
    { uuid: "d1", warehouse: "w1", code: "E1", direction: "INBOUND" },
    { uuid: "d2", warehouse: "w1", code: "S1", direction: "OUTBOUND" },
  ],
  categories: [{ uuid: "c1", name: "Embalaje" }],
  suppliers: [{ uuid: "s1", name: "Cartonajes" }],
  products: [{ uuid: "p1", sku: "CJ-1", ean: "841", name: "Caja", category: "c1", supplier: "s1", abc_class: "A", unit_cost: "2.40", units_per_pallet: 100, unit_weight_kg: "1.500", image_url: null }],
  lots: [], stockItems: [], stockPolicies: [], movements: [], lotAssignments: [], orders: [], orderLines: [], receptions: [], counts: [], transfers: [],
  members: [{ uuid: "m1", user, role: "MANAGER", job_title: "Jefa", last_access_at: null, warehouses: [{ uuid: "w1", role: "OPERATOR" }] }],
  invitations: [], legalRequests: [],
  settings: {
    trade_name: "Norvia", legal_name: "Norvia SL", tax_id: "B12345674", fiscal_address: "Calle 1", address_line2: "", postal_code: "28001", city: "Madrid", province: "Madrid",
    billing_email: "f@x.es", privacy_email: "p@x.es", billing_contact_name: "", country_code: "ES", cutoff_time: "13:00:00", picking_policy: "FEFO", version: 3,
  },
  scheduledExports: [],
  plan: { plan: "PROFESSIONAL", status: "ACTIVE", price: 149, max_warehouses: 3, max_people: 10, people: 4 },
});
const run = (raw: RawData) => toWarehouseState(raw, { now, defaultFloorConfig, organizationId: "o1" });
const stock = (uuid: string, location: string, on_hand: string, extra: Partial<RawData["stockItems"][number]> = {}) =>
  ({ uuid, location, product: "p1", lot: null, on_hand, reserved: "0", available: on_hand, status: "AVAILABLE" as const, ...extra });

describe("adaptadores de la API", () => {
  it("traduce estados y tipos a las etiquetas de la interfaz", () => {
    const raw = base();
    raw.movements = [{ uuid: "mv1", warehouse: "w1", movement_type: "COUNT_CORRECTION", product: "p1", lot: null, from_location: "l1", to_location: null, quantity: "2.000", actor: "u1", occurred_at: at(0), reference: "", justification: "Recuento" }];
    raw.receptions = [{ uuid: "r1", warehouse: "w1", code: "RC-1", supplier: "s1", dock: "d1", expected_at: at(1), status: "INCIDENT", incident_reason: "Falta un palé", asn: "A1", carrier: "T", received_by: null, lines: [] }];
    raw.scheduledExports = [{ uuid: "e1", name: "Cierre", frequency: "WEEKLY", enabled: false }];
    raw.transfers = [{ uuid: "t1", code: "TR-1", source_warehouse: "w1", target_warehouse: "w1", status: "IN_TRANSIT", pickup_at: null, inbound_dock: "d1", carrier: "", vehicle_type: "", instructions: "", created_by: "u1", lines: [] }];
    const state = run(raw);
    expect(state.movements![0]).toMatchObject({ type: "Ajuste", qty: 2, operator: "Lucía Martín", origin: "A01-1", destination: "", note: "Recuento", date: "Hoy, 10 mar", time: "12:00" });
    expect(state.receipts![0]).toMatchObject({ status: "Incidencia", dock: "E1", notes: "Falta un palé" });
    expect(state.transfersList![0]).toMatchObject({ status: "En tránsito", createdBy: "Lucía Martín", dock: "E1" });
    expect(state.scheduledExports![0]).toEqual({ id: "e1", title: "Cierre", schedule: "Semanal", format: "CSV", active: false });
    expect(state.people![0]).toMatchObject({ role: "Responsable", wh: ["Operario"], last: "Nunca" });
  });

  it("quita el prefijo del almacén de las ubicaciones", () => {
    const raw = base();
    raw.stockItems = [stock("i1", "l1", "10"), stock("i2", "l2", "30")];
    const state = run(raw);
    expect(state.items![0]).toMatchObject({ loc: "A01-2", more: 1, disp: 40, warehouse: "MAD-01", unitCost: 2.4 });
    expect(state.blockedLocations).toEqual(["MAD-01:A02-1"]);
  });

  it("agrupa el stock por producto y almacén y lo marca como bloqueado", () => {
    const raw = base();
    raw.stockItems = [stock("i1", "l3", "10"), stock("i2", "l1", "5", { status: "BLOCKED" })];
    expect(run(raw).items![0].st).toBe("blocked");
    raw.stockItems = [stock("i1", "l1", "5", { available: "0", reserved: "5" })];
    raw.stockPolicies = [{ product: "p1", warehouse: "w1", min_qty: "20", max_qty: "100" }];
    expect(run(raw).items![0]).toMatchObject({ st: "out", res: 5, min: 20, max: 100 });
    raw.stockItems = [stock("i1", "l1", "5")];
    expect(run(raw).items![0].st).toBe("low");
  });

  it("calcula el estado del lote con los umbrales de su almacén", () => {
    const raw = base();
    const lot = (uuid: string, days: number) => ({ uuid, product: "p1", lot_code: uuid, expires_at: day(days), supplier: null, cold_chain: false });
    raw.lots = [lot("urgente", 3), lot("proximo", 20), lot("vigente", 60), lot("caducado", -1)];
    raw.stockItems = raw.lots.map((l, i) => stock(`i${i}`, "l1", "10", { lot: l.uuid }));
    raw.lotAssignments = [
      { uuid: "a1", lot: "urgente", warehouse: "w1", released_at: null },
      { uuid: "a2", lot: "proximo", warehouse: "w1", released_at: at(-1) },
    ];
    const lots = Object.fromEntries(run(raw).lots!.map((l) => [l.lot, l]));
    expect(Object.entries(lots).map(([code, l]) => [code, l.status])).toEqual([["urgente", "urgent"], ["proximo", "warning"], ["vigente", "ok"], ["caducado", "blocked"]]);
    expect(lots.urgente).toMatchObject({ daysLeft: 3, assignmentId: "a1", supplier: "Cartonajes", zone: "Almacenaje", location: "A01-1" });
    expect(lots.proximo.assignmentId).toBeUndefined();
  });

  it("calcula unidades, líneas, peso y palés de un pedido", () => {
    const raw = base();
    raw.orders = [{ uuid: "o1", warehouse: "w1", code: "EX-1", status: "PENDING", cutoff_at: at(5), destination_address: "Calle 1", customer: "Cliente", carrier: "DHL", service: "24h", notes: "", dock: "d2" }];
    raw.orderLines = [
      { uuid: "ol1", order: "o1", product: "p1", quantity: "250.000", weight_kg: "375.000" },
      { uuid: "ol2", order: "o1", product: "p1", quantity: "50.000", weight_kg: "75.000" },
    ];
    const [shipment] = run(raw).shipments!;
    // ⌈250/100⌉ + ⌈50/100⌉
    expect(shipment).toMatchObject({ units: 300, linesCount: 2, pallets: 4, weightKg: 450, dock: "S1", status: "Pendiente" });
    expect(run(raw).shipmentLines).toEqual({ "EX-1": [{ sku: "CJ-1", qty: 250 }, { sku: "CJ-1", qty: 50 }] });
  });

  it("marca con retraso solo lo pendiente o en picking pasado su corte", () => {
    const raw = base();
    const order = (code: string, status: RawData["orders"][number]["status"], hours: number) =>
      ({ uuid: code, warehouse: "w1", code, status, cutoff_at: at(hours), destination_address: "", customer: "", carrier: "", service: "", notes: "", dock: null });
    raw.orders = [order("a", "PENDING", -1), order("b", "PICKING", -1), order("c", "PACKED", -1), order("d", "SHIPPED", -1), order("e", "PENDING", 1)];
    const state = run(raw);
    expect(state.shipments!.map((s) => s.status)).toEqual(["Con retraso", "Con retraso", "Empaquetado", "Expedido", "Pendiente"]);
    expect(state.warehouses![0]).toMatchObject({ late: 2, pending: 2, picking: 1, packed: 1, shipped: 1 });
  });

  it("oculta los documentos cancelados o rechazados", () => {
    const raw = base();
    raw.orders = [{ uuid: "o1", warehouse: "w1", code: "EX-1", status: "CANCELLED", cutoff_at: at(1), destination_address: "", customer: "", carrier: "", service: "", notes: "", dock: null }];
    raw.transfers = [{ uuid: "t1", code: "TR-1", source_warehouse: "w1", target_warehouse: "w1", status: "CANCELLED", pickup_at: null, inbound_dock: null, carrier: "", vehicle_type: "", instructions: "", created_by: null, lines: [] }];
    const count = (uuid: string, status: RawData["counts"][number]["status"]) =>
      ({ uuid, warehouse: "w1", code: uuid, zone: null, aisle: "A01", status, counted_by: "u1", created_at: at(-2), lines: [{ uuid: `${uuid}-1`, location: "l1", product: "p1", expected_qty: "10", counted_qty: "8" }] });
    raw.counts = [count("c1", "REJECTED"), count("c2", "PENDING_APPROVAL")];
    const state = run(raw);
    expect(state.shipments).toEqual([]);
    expect(state.transfersList).toEqual([]);
    expect(state.cycleCounts!.map((c) => c.code)).toEqual(["c2"]);
    expect(state.cycleCounts![0]).toMatchObject({ status: "Pendiente de aprobar", scope: "Pasillo A01", netDiff: -2, locationsTotal: 1, locationsCounted: 1 });
    expect(state.cycleCounts![0].discrepancies).toEqual([{ id: "c2-1", sku: "CJ-1", name: "Caja", location: "A01-1", expected: 10, counted: 8, diff: -2 }]);
  });

  it("une el layout con los muelles", () => {
    const floor = run(base()).floorConfigByWarehouse!["MAD-01"];
    expect(floor).toMatchObject({ aislesCount: 9, racksPerAisle: defaultFloorConfig.racksPerAisle, inboundDocks: ["E1"], outboundDocks: ["S1"] });
  });

  it("quita el prefijo del almacén solo al principio del código", () => {
    const raw = base();
    raw.locations[0].code = "MAD-01-MAD-01-1";
    raw.stockItems = [stock("i1", "l1", "10")];
    expect(run(raw).items![0].loc).toBe("MAD-01-1");
  });

  it("ofrece todas las líneas de un recuento abierto para poder contarlas", () => {
    const raw = base();
    raw.counts = [{ uuid: "c1", warehouse: "w1", code: "CT-1", zone: null, aisle: "A01", status: "OPEN", counted_by: null, created_at: at(-1), lines: [{ uuid: "cl1", location: "l1", product: "p1", expected_qty: "10", counted_qty: null }] }];
    expect(run(raw).cycleCounts![0].discrepancies).toEqual([{ id: "cl1", sku: "CJ-1", name: "Caja", location: "A01-1", expected: 10, counted: 10, diff: 0 }]);
  });

  it("lista las invitaciones vivas como personas pendientes", () => {
    const raw = base();
    raw.invitations = [
      { uuid: "iv1", email: "nueva@x.es", role: "OPERATOR", grants: [{ warehouse: "w1", role: "VIEWER" }], status: "PENDING", expires_at: at(24) },
      { uuid: "iv2", email: "caducada@x.es", role: "OPERATOR", grants: [], status: "PENDING", expires_at: at(-24) },
      { uuid: "iv3", email: "aceptada@x.es", role: "OPERATOR", grants: [], status: "ACCEPTED", expires_at: at(24) },
    ];
    expect(run(raw).people!.slice(1)).toEqual([{ id: "iv1", name: "nueva@x.es", job: "Invitación pendiente", role: "Operario", wh: ["Solo consulta"], last: "Pendiente" }]);
  });

  it("construye los ajustes, el perfil legal y el catálogo de traspasos", () => {
    const raw = base();
    raw.products.push({ ...raw.products[0], uuid: "p2", sku: "SIN-PALE", units_per_pallet: null });
    raw.legalRequests = [
      { uuid: "q1", kind: "IDENTITY", reason: "Cambio", proposed: { legal_name: "Otra SL", tax_id: "B12345674" }, status: "PENDING", created_at: at(-1) },
      { uuid: "q2", kind: "PRIVACY", reason: "Revisar", proposed: {}, status: "APPROVED", created_at: at(-2) },
    ];
    const state = run(raw);
    expect(state.settings).toMatchObject({
      name: "Norvia", legalName: "Norvia SL", taxId: "B12345674", cutoff: "13:00", picking: "FEFO", fefo: true,
      fiscalAddress: { line1: "Calle 1", postalCode: "28001", city: "Madrid", provinceCode: "28", countryCode: "ES" },
    });
    expect(state.legalProfile).toMatchObject({ organizationId: "o1", version: 3, verification: "verified", pendingBillingEmail: null });
    expect(state.legalProfile!.requests).toEqual([
      { id: "q1", kind: "identity", status: "pending", organizationId: "o1", actor: "", createdAt: at(-1), reason: "Cambio", proposedIdentity: { legalName: "Otra SL", taxId: "B12345674" } },
    ]);
    expect(state.transferSeed).toEqual([{ sku: "CJ-1", name: "Caja", avail: 0, min: 0, qty: 0, dest: "", pallet: 100, kg: 1.5 }]);
  });

  it("traduce las provincias bilingües de la lista al nombre de la API", () => {
    const raw = base();
    raw.settings.province = "Álava";
    expect(run(raw).settings.fiscalAddress.provinceCode).toBe("01");
  });

  it("describe el plan", () => {
    expect(run(base()).planSummary).toEqual({
      name: "Plan Profesional", description: "Hasta 3 almacenes y 10 personas · 149 €/mes", status: "Al corriente de pago",
      maxWarehouses: 3, maxPeople: 10, activePeopleCount: 4,
    });
    const raw = base();
    raw.plan = { ...raw.plan, plan: "BASIC", max_warehouses: 1, price: 49 };
    expect(run(raw).planSummary).toMatchObject({ name: "Plan Básico", description: "Hasta 1 almacén y 10 personas · 49 €/mes" });
  });
});

describe("toSessionState", () => {
  const me = (over: Partial<MeRaw> = {}): MeRaw => ({
    uuid: "u1", username: "lucia", email: "l@x.es", first_name: "Lucía", last_name: "Martín",
    last_organization: null,
    memberships: [
      { uuid: "m1", role: "MANAGER", organization: { uuid: "o1", name: "Norvia", logo_url: null }, warehouses: [{ code: "MAD-01" }] },
      { uuid: "m2", role: "ADMINISTRATOR", organization: { uuid: "o2", name: "Ariza", logo_url: "http://x/logo.png" }, warehouses: [] },
    ],
    pending_invitations: [{ uuid: "i1", organization: { uuid: "o3", name: "Lumen", logo_url: null }, role: "VIEWER" }],
    ...over,
  });

  it("construye organizaciones, permisos, persona y logo", () => {
    const s = toSessionState(me({ last_organization: "o2" }), null);
    expect(s.organizations).toMatchObject([
      { id: "o1", name: "Norvia", role: "Responsable", warehouses: ["MAD-01"], available: true },
      { id: "o2", name: "Ariza", role: "Administración", warehouses: [] },
    ]);
    expect(s.organizationPermissions.o1.manageGeneralSettings).toBe(false);
    expect(s.organizationPermissions.o2.manageGeneralSettings).toBe(true);
    expect(s.user).toMatchObject({ firstName: "Lucía", name: "Lucía Martín", email: "l@x.es", role: "Administración" });
    expect(s.brand.logo).toBe("http://x/logo.png");
    expect(s.invitations).toEqual([{ id: "i1", organization: "Lumen", role: "Solo consulta" }]);
  });

  it("elige la organización activa: guardada, última o primera", () => {
    expect(toSessionState(me({ last_organization: "o2" }), "o1").activeOrgId).toBe("o1");
    expect(toSessionState(me({ last_organization: "o2" }), "borrada").activeOrgId).toBe("o2");
    expect(toSessionState(me(), null).activeOrgId).toBe("o1");
    expect(toSessionState(me({ memberships: [] }), "o1").activeOrgId).toBe("");
  });
});

describe("nombre visible sin nombre en Cognito", () => {
  it("usa el correo y no el username (que es el sub)", () => {
    const s = toSessionState({ uuid: "u9", username: "c1a0de00-sub", email: "c@x.es", first_name: "", last_name: "",
      last_organization: null, memberships: [], pending_invitations: [] } as MeRaw, null);
    expect(s.user.name).toBe("c@x.es");
    const raw = base();
    raw.members = [{ ...raw.members[0]!, user: { uuid: "u9", username: "c1a0de00-sub", email: "c@x.es", first_name: "", last_name: "" } }];
    expect(run(raw).people?.[0]?.name).toBe("c@x.es");
  });
});

describe("toAnalytics", () => {
  const raw: RawAnalytics = {
    days: 30, since: "2026-02-08T12:00:00Z", rotation_days: 12.5,
    abc: [{ abc_class: "A", products: 3, exit_lines: 8, exit_lines_pct: 80, locations: 4, count_accuracy_pct: 97.5 }, { abc_class: "C", products: 1, exit_lines: 0, exit_lines_pct: 0, locations: 1, count_accuracy_pct: null }],
    shrinkage: [{ reason: "DAMAGE", warehouse: "MAD-01", incidents: 2, units: "5.000", value: "12.50" }],
    warehouses: [{ uuid: "w1", reception_delay_minutes: -3.5, orders_shipped: 6, shipped_per_day: 0.2 }, { uuid: "w2", reception_delay_minutes: null, orders_shipped: 0, shipped_per_day: 0 }],
  };

  it("renombra los campos, convierte los decimales y indexa los almacenes por uuid", () => {
    expect(toAnalytics(raw)).toEqual({
      days: 30, rotationDays: 12.5,
      abc: [{ cls: "A", products: 3, exitLinesPct: 80, locations: 4, accuracyPct: 97.5 }, { cls: "C", products: 1, exitLinesPct: 0, locations: 1, accuracyPct: null }],
      shrinkage: [{ reason: "DAMAGE", warehouse: "MAD-01", incidents: 2, units: 5, value: 12.5 }],
      warehouses: { w1: { receptionDelayMinutes: -3.5, shipped: 6, shippedPerDay: 0.2 }, w2: { receptionDelayMinutes: null, shipped: 0, shippedPerDay: 0 } },
    });
  });
});
