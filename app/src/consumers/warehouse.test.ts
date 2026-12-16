import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { RawData } from "./adapters";

// El servidor es un mapa de rutas sobre un fetch falso: los tests comprueban la petición exacta y el estado adaptado tras volver a pedir.
// Los datos de cada organización se sirven por la cabecera X-Organization.
type Body = Record<string, unknown> | undefined;
type Call = { method: string; path: string; query: string; body: Body; headers: Record<string, string>; form?: FormData };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });

const user = { uuid: "u1", username: "lucia", email: "l@x.es", first_name: "Lucía", last_name: "Martín" };
const world = (): RawData => ({
  warehouses: [
    { uuid: "w1", code: "MAD-01", name: "Coslada", city: "Madrid", color_index: 0, is_active: true, layout: {}, expiry_warning_days: 30, expiry_critical_days: 7 },
    { uuid: "w2", code: "BCN-02", name: "El Prat", city: "Barcelona", color_index: 1, is_active: true, layout: {}, expiry_warning_days: 30, expiry_critical_days: 7 },
  ],
  zones: [{ uuid: "z1", warehouse: "w1", name: "Almacenaje" }, { uuid: "z2", warehouse: "w2", name: "Almacenaje" }],
  locations: [
    { uuid: "l1", zone: "z1", code: "MAD-01-A01-1", aisle: "A01", status: "AVAILABLE" },
    { uuid: "l2", zone: "z1", code: "MAD-01-A01-2", aisle: "A01", status: "BLOCKED" },
    { uuid: "l3", zone: "z2", code: "BCN-02-B01-1", aisle: "B01", status: "AVAILABLE" },
  ],
  docks: [
    { uuid: "d1", warehouse: "w1", code: "E1", direction: "INBOUND" },
    { uuid: "d2", warehouse: "w2", code: "E1", direction: "INBOUND" },
  ],
  categories: [{ uuid: "c1", name: "Embalaje" }],
  suppliers: [{ uuid: "s1", name: "Cartonajes" }],
  products: [
    { uuid: "p1", sku: "CJ-1", ean: "", name: "Caja", category: "c1", supplier: "s1", abc_class: "A", unit_cost: "2.40", units_per_pallet: 100, unit_weight_kg: "1.500", image_url: null },
    { uuid: "p2", sku: "FS-2", ean: "", name: "Film", category: "c1", supplier: null, abc_class: "B", unit_cost: null, units_per_pallet: null, unit_weight_kg: null, image_url: null },
  ],
  lots: [
    { uuid: "lot1", product: "p1", lot_code: "LT-1", expires_at: new Date(Date.now() + 90 * 86400000).toISOString().slice(0, 10), supplier: null, cold_chain: false },
    { uuid: "lot2", product: "p1", lot_code: "LT-2", expires_at: new Date(Date.now() - 5 * 86400000).toISOString().slice(0, 10), supplier: null, cold_chain: false },
  ],
  stockItems: [
    { uuid: "i1", location: "l1", product: "p1", lot: "lot1", on_hand: "10.000", reserved: "0.000", available: "10.000", status: "AVAILABLE" },
    { uuid: "i2", location: "l2", product: "p1", lot: "lot2", on_hand: "30.000", reserved: "0.000", available: "30.000", status: "AVAILABLE" },
    { uuid: "i3", location: "l3", product: "p2", lot: null, on_hand: "5.000", reserved: "0.000", available: "5.000", status: "AVAILABLE" },
  ],
  stockPolicies: [{ product: "p1", warehouse: "w1", min_qty: "5", max_qty: "100" }],
  movements: [],
  lotAssignments: [{ uuid: "a1", lot: "lot1", warehouse: "w1", released_at: null }],
  orders: ["PENDING", "PICKING", "PACKED"].map((status, i) => ({
    uuid: `o${i + 1}`, warehouse: "w1", code: `EX-${i + 1}`, status: status as "PENDING", cutoff_at: new Date(Date.now() + 86400000).toISOString(),
    destination_address: "Calle 1", customer: "Cliente", carrier: "DHL", service: "24h", notes: "", dock: null,
  })),
  orderLines: [{ uuid: "ol2", order: "o2", product: "p1", quantity: "4.000", weight_kg: "6.000" }],
  receptions: [
    { uuid: "r1", warehouse: "w1", code: "RC-1", supplier: "s1", dock: "d1", expected_at: new Date().toISOString(), status: "EXPECTED", incident_reason: "", asn: "", carrier: "", received_by: null,
      lines: [{ uuid: "rl1", product: "p1", expected_qty: "20.000", received_qty: "0.000", lot_code: "LT-9", expires_at: "2027-01-31", putaway_location: "l1" }] },
    { uuid: "r2", warehouse: "w1", code: "RC-2", supplier: null, dock: null, expected_at: new Date().toISOString(), status: "EXPECTED", incident_reason: "", asn: "", carrier: "", received_by: null,
      lines: [{ uuid: "rl2", product: "p1", expected_qty: "8.000", received_qty: "0.000", lot_code: "", expires_at: null, putaway_location: null }] },
  ],
  counts: [{
    uuid: "ct1", warehouse: "w1", code: "CT-1", zone: null, aisle: "A01", status: "OPEN", counted_by: null, created_at: new Date().toISOString(),
    lines: [{ uuid: "cl1", location: "l1", product: "p1", expected_qty: "10.000", counted_qty: null }, { uuid: "cl2", location: "l2", product: "p1", expected_qty: "30.000", counted_qty: null }],
  }, {
    uuid: "ct2", warehouse: "w1", code: "CT-2", zone: null, aisle: "A01", status: "PENDING_APPROVAL", counted_by: "u1", created_at: new Date().toISOString(),
    lines: [{ uuid: "cl3", location: "l1", product: "p1", expected_qty: "10.000", counted_qty: "9.000" }],
  }],
  transfers: ["DRAFT", "CONFIRMED", "IN_TRANSIT"].map((status, i) => ({
    uuid: `t${i + 1}`, code: `TR-${i + 1}`, source_warehouse: "w1", target_warehouse: "w2", status: status as "DRAFT", pickup_at: null, inbound_dock: null, carrier: "", vehicle_type: "", instructions: "", created_by: "u1", lines: [],
  })),
  members: [
    { uuid: "m1", user, role: "ADMINISTRATOR", job_title: "Jefa", last_access_at: null, warehouses: [] },
    { uuid: "m2", user: { ...user, uuid: "u2", email: "o@x.es", first_name: "Omar", last_name: "Gil" }, role: "OPERATOR", job_title: "", last_access_at: null, warehouses: [{ uuid: "w1", role: "VIEWER" }] },
  ],
  invitations: [],
  legalRequests: [],
  scheduledExports: [{ uuid: "e1", name: "Cierre", frequency: "WEEKLY", enabled: true }],
  settings: {
    trade_name: "Norvia", legal_name: "Norvia SL", tax_id: "B12345674", fiscal_address: "Calle 1", address_line2: "", postal_code: "28001", city: "Madrid", province: "Madrid",
    billing_email: "f@x.es", privacy_email: "p@x.es", billing_contact_name: "", country_code: "ES", cutoff_time: "13:00:00", picking_policy: "FEFO", version: 3,
  },
  plan: { plan: "BASIC", status: "ACTIVE", price: 49, max_warehouses: 2, max_people: 5, people: 2 },
});

// Una organización con un solo almacén y nada más, para distinguirla de la primera.
const otherOrganization = (): RawData => ({
  ...world(), warehouses: [{ ...world().warehouses[0], uuid: "w9", code: "ZAZ-09" }],
  zones: [], locations: [], docks: [], lots: [], stockItems: [], stockPolicies: [], lotAssignments: [], orders: [], orderLines: [], receptions: [], counts: [], transfers: [],
});

const LISTS: Record<string, keyof RawData> = {
  "/api/warehouses": "warehouses", "/api/zones": "zones", "/api/locations": "locations", "/api/docks": "docks", "/api/categories": "categories",
  "/api/suppliers": "suppliers", "/api/products": "products", "/api/lots": "lots", "/api/stock-items": "stockItems", "/api/stock-policies": "stockPolicies",
  "/api/lot-assignments": "lotAssignments", "/api/stock-movements": "movements", "/api/orders": "orders", "/api/order-lines": "orderLines",
  "/api/receptions": "receptions", "/api/transfers": "transfers", "/api/cycle-counts": "counts", "/api/members": "members", "/api/invitations": "invitations",
  "/api/legal-change-requests": "legalRequests", "/api/scheduled-exports": "scheduledExports",
};

const me = (orgs: string[]) => ({
  ...user, last_organization: null, pending_invitations: [],
  memberships: orgs.map((id) => ({ uuid: `m-${id}`, role: "ADMINISTRATOR", organization: { uuid: id, name: id, logo_url: null }, warehouses: [] })),
});

let calls: Call[];
let data: Record<string, RawData>;
// Respuestas a rutas que no son un listado (acciones y recursos sueltos); una función puede además cambiar los datos.
let routes: Record<string, (body: Body, call: Call) => unknown>;
let gate: Record<string, Promise<void>>;
// Rutas que responden con un error en lugar de sus datos.
let failing: Record<string, [number, string, unknown?]>;

async function fresh(orgs = ["o1"]) {
  vi.resetModules();
  vi.doMock("./session", () => ({ getAccessToken: async () => "tok", onUnauthorized: vi.fn(), logout: vi.fn() }));
  data = Object.fromEntries(orgs.map((id) => [id, world()]));
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
  vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
    const { pathname, search } = new URL(url);
    const headers = init.headers as Record<string, string>;
    const call: Call = {
      method: init.method!, path: pathname, query: search, headers, body: typeof init.body === "string" ? JSON.parse(init.body) : undefined,
      form: init.body instanceof FormData ? init.body : undefined,
    };
    calls.push(call);
    const key = `${call.method} ${pathname}`;
    await gate[`${headers["X-Organization"]} ${pathname}`];
    if (failing[key]) return json(failing[key][2] ?? { detail: failing[key][1] }, failing[key][0]);
    if (routes[key]) return json(routes[key](call.body, call));
    if (call.method === "GET" && pathname === "/api/me") return json(me(orgs));
    const raw = data[headers["X-Organization"]];
    if (call.method === "GET" && raw) {
      if (pathname === "/api/organization-settings") return json(raw.settings);
      if (pathname === "/api/plan") return json(raw.plan);
      if (LISTS[pathname]) {
        const rows = raw[LISTS[pathname]] as unknown[];
        return json({ count: rows.length, results: rows });
      }
    }
    if (call.method === "POST" && pathname.endsWith("/enter")) return new Response(null, { status: 204 });
    return json({ detail: `Sin ruta ${key}` }, 404);
  });
  const { sessionConsumer } = await import("./sessions");
  await sessionConsumer.load();
  const { warehouseConsumer } = await import("./warehouse");
  await warehouseConsumer.load();
  calls = [];
  return { w: warehouseConsumer, session: sessionConsumer };
}

const sent = (method: string, path: string) => {
  const found = calls.filter((c) => c.method === method && c.path === path);
  expect(found, `${method} ${path}`).toHaveLength(1);
  return found[0];
};
const writes = () => calls.filter((c) => c.method !== "GET").map((c) => `${c.method} ${c.path}`);
const fetched = () => new Set(calls.filter((c) => c.method === "GET").map((c) => c.path));

beforeEach(() => {
  calls = [];
  routes = {};
  gate = {};
  failing = {};
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.doUnmock("./session");
});

describe("analítica", () => {
  const analytics = { days: 7, since: "2026-01-01T00:00:00Z", rotation_days: null, abc: [], shrinkage: [], warehouses: [{ uuid: "w1", reception_delay_minutes: 10, orders_shipped: 7, shipped_per_day: 1 }] };

  it("pide el periodo y el almacén y publica el resultado adaptado", async () => {
    const { w } = await fresh();
    expect(w.getSnapshot().analytics).toBeNull();
    routes["GET /api/reports/analytics"] = () => analytics;
    await w.loadAnalytics(7, "w1");
    expect(sent("GET", "/api/reports/analytics").query).toBe("?days=7&warehouse=w1");
    expect(w.getSnapshot().analytics).toMatchObject({ days: 7, rotationDays: null, warehouses: { w1: { shippedPerDay: 1 } } });
    calls = [];
    await w.loadAnalytics(30);
    expect(sent("GET", "/api/reports/analytics").query).toBe("?days=30");
  });

  it("una respuesta vieja no pisa a la nueva", async () => {
    const { w } = await fresh();
    routes["GET /api/reports/analytics"] = (_body, call) => ({ ...analytics, days: Number(new URLSearchParams(call.query).get("days")) });
    let release!: () => void;
    gate["o1 /api/reports/analytics"] = new Promise((resolve) => { release = resolve; });
    const slow = w.loadAnalytics(7);
    gate = {};
    await w.loadAnalytics(90);
    release();
    await slow;
    expect(w.getSnapshot().analytics?.days).toBe(90);
  });

  it("un fallo queda en el error de los informes, no en el global", async () => {
    const { w } = await fresh();
    failing["GET /api/reports/analytics"] = [400, "Tiene que ser 7, 30 o 90."];
    await w.loadAnalytics(7);
    expect(w.getSnapshot()).toMatchObject({ error: null, analyticsLoading: false });
    expect(w.getSnapshot().analyticsError).toBeTruthy();
  });

  it("mientras carga un periodo no enseña las cifras del anterior", async () => {
    const { w } = await fresh();
    routes["GET /api/reports/analytics"] = () => analytics;
    await w.loadAnalytics(7);
    let release!: () => void;
    gate["o1 /api/reports/analytics"] = new Promise((resolve) => { release = resolve; });
    const next = w.loadAnalytics(30);
    expect(w.getSnapshot()).toMatchObject({ analytics: null, analyticsLoading: true, analyticsError: null });
    release();
    await next;
    expect(w.getSnapshot()).toMatchObject({ analyticsLoading: false, analytics: { days: 7 } });
  });
});

describe("carga", () => {
  it("pide cada grupo y publica el estado adaptado", async () => {
    const { w } = await fresh();
    const state = w.getSnapshot();
    expect(state.loading).toBe(false);
    expect(state.error).toBeNull();
    expect(state.warehouses.map((x) => [x.id, x.code])).toEqual([["w1", "MAD-01"], ["w2", "BCN-02"]]);
    expect(state.items.find((i) => i.warehouse === "MAD-01")).toMatchObject({ id: "p1", sku: "CJ-1", disp: 40 });
    expect(state.receipts[0]).toMatchObject({ id: "r1", status: "Programada" });
    expect(state.settings).toMatchObject({ name: "Norvia", cutoff: "13:00" });
    expect(state.legalProfile).toMatchObject({ organizationId: "o1", version: 3 });
    expect(state.planSummary).toMatchObject({ name: "Plan Básico", maxWarehouses: 2, activePeopleCount: 2 });
    expect(state.transferSeed.map((l) => l.sku)).toEqual(["CJ-1"]);
    expect(state.people.map((p) => p.id)).toEqual(["m1", "m2"]);
  });

  it("manda Bearer y X-Organization y pide todos los recursos", async () => {
    const { w } = await fresh();
    await w.load();
    const get = calls.find((c) => c.path === "/api/warehouses")!;
    expect(get.headers).toMatchObject({ Authorization: "Bearer tok", "X-Organization": "o1" });
    expect(fetched()).toEqual(new Set([...Object.keys(LISTS), "/api/organization-settings", "/api/plan"]));
  });

  it("el histórico se pide a la API con ?since de hace 90 días; el resto, entero", async () => {
    const { w } = await fresh();
    const since = (path: string) => new URLSearchParams(calls.find((c) => c.path === path)!.query).get("since");
    await w.refresh(["movements", "orders", "receptions", "transfers", "counts", "catalog"]);
    for (const path of ["/api/stock-movements", "/api/orders", "/api/order-lines", "/api/receptions", "/api/transfers", "/api/cycle-counts"]) {
      const days = (Date.now() - new Date(since(path)!).getTime()) / 86400000;
      expect(days, path).toBeGreaterThan(89.9);
      expect(days, path).toBeLessThan(90.1);
    }
    expect(since("/api/products")).toBeNull();
  });

  it("un refresco de stock trae también productos, lotes y ubicaciones nuevos", async () => {
    const { w } = await fresh();
    data.o1.products.push({ ...data.o1.products[1], uuid: "p3", sku: "NU-3", name: "Nuevo" });
    data.o1.lots.push({ uuid: "lot3", product: "p3", lot_code: "LT-3", expires_at: null, supplier: null, cold_chain: false });
    data.o1.stockItems.push({ uuid: "i4", location: "l1", product: "p3", lot: "lot3", on_hand: "2.000", reserved: "0.000", available: "2.000", status: "AVAILABLE" });
    await w.refresh(["stock"]);
    expect(w.getSnapshot().lots.map((l) => l.lot)).toContain("LT-3");
    expect(fetched()).toContain("/api/lots");
  });

  it("un refresco lento no devuelve a su estado anterior lo que otro ya ha actualizado", async () => {
    const { w } = await fresh();
    let release!: () => void;
    gate["o1 /api/stock-items"] = new Promise((resolve) => { release = resolve; });
    const slow = w.refresh(["stock"]);
    data.o1.counts = data.o1.counts.map((c) => ({ ...c, status: "APPROVED" as const }));
    await w.refresh(["counts"]);
    release();
    await slow;
    expect(w.getSnapshot().cycleCounts.map((c) => c.status)).toEqual(["Aprobado", "Aprobado"]);
  });

  it("un refresco de stock sin referencias nuevas no vuelve a pedir catálogo ni almacenes", async () => {
    const { w } = await fresh();
    data.o1.stockItems[0] = { ...data.o1.stockItems[0], on_hand: "7.000", available: "7.000" };
    await w.refresh(["stock"]);
    expect([...fetched()].sort()).toEqual(["/api/lot-assignments", "/api/stock-items", "/api/stock-policies"]);
    expect(w.getSnapshot().items.find((i) => i.sku === "CJ-1" && i.warehouse === "MAD-01")).toBeTruthy();
  });

  it("sin permiso para ver las invitaciones, la lista de personas solo tiene a los miembros", async () => {
    const { w } = await fresh();
    failing["GET /api/invitations"] = [403, "No permission"];
    await w.refresh(["people"]);
    expect(w.getSnapshot().people).toHaveLength(2);
    expect(w.getSnapshot().error).toBeNull();
  });

  it("un fallo de la API queda en error y deja de cargar", async () => {
    const { w } = await fresh();
    failing["GET /api/plan"] = [503, ""];
    await w.load();
    expect(w.getSnapshot()).toMatchObject({ loading: false, error: "No se pudo conectar con el servidor." });
  });
});

describe("cambio de organización", () => {
  it("vacía los datos de la anterior y carga los de la nueva con su cabecera", async () => {
    const { w, session } = await fresh(["o1", "o2"]);
    data.o2 = otherOrganization();
    expect(w.getSnapshot().warehouses).toHaveLength(2);
    await session.selectOrganization("o2");
    await vi.waitFor(() => expect(w.getSnapshot().warehouses.map((x) => x.code)).toEqual(["ZAZ-09"]));
    expect(calls.filter((c) => c.path === "/api/warehouses").at(-1)!.headers["X-Organization"]).toBe("o2");
    expect(w.getSnapshot().legalProfile.organizationId).toBe("o2");
  });

  it("descarta la respuesta de una organización que ya no está activa", async () => {
    const { w, session } = await fresh(["o1", "o2"]);
    data.o2 = otherOrganization();
    let release!: () => void;
    gate["o1 /api/warehouses"] = new Promise((resolve) => { release = resolve; });
    const slow = w.refresh(["layout"]);
    await session.selectOrganization("o2");
    await vi.waitFor(() => expect(w.getSnapshot().warehouses.map((x) => x.code)).toEqual(["ZAZ-09"]));
    release();
    await slow;
    expect(w.getSnapshot().warehouses.map((x) => x.code)).toEqual(["ZAZ-09"]);
  });
});

describe("inventario", () => {
  it("ajusta el stock-item de la ubicación, no el producto", async () => {
    const { w } = await fresh();
    routes["POST /api/stock-adjustments"] = () => ({});
    await w.adjustItemStock({ warehouse: "MAD-01", sku: "CJ-1", itemName: "Caja", qty: -3, location: "A01-2", note: "Rotura" });
    expect(sent("POST", "/api/stock-adjustments").body).toEqual({ stock_item: "i2", delta: -3, reason: "OTHER", justification: "Rotura" });
    expect(fetched()).toContain("/api/stock-movements");
  });

  it.each([
    ["Recepción", 5, "POST /api/stock-movements/entries", { warehouse: "w1", sku: "CJ-1", quantity: 5, location: "l1", reference: "nota" }],
    ["Expedición", -5, "POST /api/stock-movements/exits", { warehouse: "w1", sku: "CJ-1", quantity: 5, reference: "nota" }],
    ["Ajuste", -2, "POST /api/stock-adjustments", { stock_item: "i1", delta: -2, reason: "OTHER", justification: "nota" }],
    ["Reubicación", 10, "POST /api/stock-items/i1/relocate", { to_location: "l2", quantity: 10 }],
  ] as const)("registra %s con la petición de su endpoint", async (type, qty, route, body) => {
    const { w } = await fresh();
    routes[route] = () => ({});
    await w.registerMovement({ sku: "CJ-1", warehouse: "MAD-01", type, qty, origin: "A01-1", destination: type === "Reubicación" ? "A01-2" : "A01-1", note: "nota" });
    expect(writes()).toEqual([route]);
    expect(calls.find((c) => `${c.method} ${c.path}` === route)!.body).toEqual(body);
  });

  it("busca la ubicación dentro del almacén: el código solo es único en su almacén", async () => {
    const { w } = await fresh();
    // Mismo código en otro almacén, antes en la lista: no debe ganar.
    data.o1.locations.unshift({ uuid: "l9", zone: "z2", code: "MAD-01-A01-1", aisle: "A01", status: "AVAILABLE" });
    await w.refresh(["layout"]);
    routes["POST /api/stock-movements/entries"] = () => ({});
    await w.registerMovement({ sku: "CJ-1", warehouse: "MAD-01", type: "Recepción", qty: 1, origin: "A01-1", destination: "A01-1", note: "" });
    expect(sent("POST", "/api/stock-movements/entries").body).toMatchObject({ location: "l1" });
  });

  it("un ajuste sin motivo se rechaza en español antes de llamar a la API", async () => {
    const { w } = await fresh();
    await expect(w.registerMovement({ sku: "CJ-1", warehouse: "MAD-01", type: "Ajuste", qty: -1, origin: "A01-1", destination: "A01-1", note: "  " })).rejects.toThrow("Indica el motivo del ajuste.");
    await expect(w.adjustItemStock({ warehouse: "MAD-01", sku: "CJ-1", itemName: "Caja", qty: -1, location: "A01-1", note: "" })).rejects.toThrow("Indica el motivo del ajuste.");
    expect(writes()).toEqual([]);
  });

  it("un traspaso no se registra como movimiento", async () => {
    const { w } = await fresh();
    await expect(w.registerMovement({ sku: "CJ-1", warehouse: "MAD-01", type: "Traspaso", qty: 1, origin: "", destination: "" })).rejects.toThrow("traspaso");
    expect(writes()).toEqual([]);
  });

  it("una importación es una sola petición a la API, con la ubicación completa", async () => {
    const { w } = await fresh();
    routes["POST /api/stock-items/import"] = () => ({ created: 2 });
    await w.createOrImportItems([
      { sku: "NU-1", name: "Nuevo", cat: "Etiquetas", loc: " A01-1 ", warehouse: "MAD-01", disp: 12, min: 4, unitCost: 1.5 },
      { sku: "CJ-1", loc: "B01-1", warehouse: "BCN-02", disp: "3", min: "1" } as never,
    ]);
    expect(writes()).toEqual(["POST /api/stock-items/import"]);
    expect(sent("POST", "/api/stock-items/import").body).toEqual({ items: [
      { sku: "NU-1", name: "Nuevo", category: "Etiquetas", warehouse: "MAD-01", location: "MAD-01-A01-1", quantity: 12, min_qty: 4, unit_cost: 1.5 },
      { sku: "CJ-1", name: "", category: "", warehouse: "BCN-02", location: "BCN-02-B01-1", quantity: "3", min_qty: "1" },
    ] });
    expect(fetched()).toContain("/api/products");
  });

  it("el error de una fila que da la API llega tal cual, y sin lista no se llama a la API", async () => {
    const { w } = await fresh();
    await expect(w.createOrImportItems([null as never])).rejects.toThrow("Cada artículo debe ser un objeto.");
    await expect(w.createOrImportItems([])).rejects.toThrow("Introduce una lista de artículos.");
    expect(writes()).toEqual([]);
    // La forma real del 400: {items: ["Artículo N: …"]}.
    failing["POST /api/stock-items/import"] = [400, "", { items: ["Artículo 2: el SKU CJ-1 ya existe en MAD-01."] }];
    const item = { sku: "CJ-1", name: "Caja", cat: "Embalaje", loc: "A01-1", warehouse: "MAD-01", disp: 1, min: 0 };
    await expect(w.createOrImportItems([item, item])).rejects.toThrow("Artículo 2: el SKU CJ-1 ya existe en MAD-01.");
  });

  it("sube la foto de un producto como multipart con el campo file", async () => {
    const { w } = await fresh();
    routes["PUT /api/products/p1/image"] = () => ({});
    await w.uploadProductImage("p1", new Blob(["x"], { type: "image/png" }));
    expect(sent("PUT", "/api/products/p1/image").form!.get("file")).toBeInstanceOf(Blob);
    expect(fetched()).toContain("/api/products");
  });
});

describe("lotes", () => {
  it("FEFO de todos los almacenes o de uno", async () => {
    const { w } = await fresh();
    routes["POST /api/lots/fefo"] = () => [];
    await w.prioritizeFefo("all");
    await w.prioritizeFefo("BCN-02");
    expect(calls.filter((c) => c.path === "/api/lots/fefo").map((c) => c.body)).toEqual([{}, { warehouse: "w2" }]);
    expect(fetched()).toContain("/api/lot-assignments");
  });

  it("asigna un lote en su almacén y libera su retención", async () => {
    const { w } = await fresh();
    routes["POST /api/lots/lot1/assign"] = () => [];
    routes["POST /api/lot-assignments/a1/release"] = () => {
      data.o1.lotAssignments[0].released_at = new Date().toISOString();
      return {};
    };
    expect(w.getSnapshot().lots.find((l) => l.id === "lot1")!.assignmentId).toBe("a1");
    await w.assignLotToPicking("lot1", "MAD-01");
    await w.releaseLotAssignment("a1");
    expect(sent("POST", "/api/lots/lot1/assign").body).toEqual({ warehouse: "w1" });
    expect(w.getSnapshot().lots.find((l) => l.id === "lot1")!.assignmentId).toBeUndefined();
  });

  it("bloquea un lote vigente y retira uno caducado", async () => {
    const { w } = await fresh();
    routes["POST /api/lots/lot1/block"] = () => ({});
    routes["POST /api/lots/lot2/withdraw"] = () => ({});
    await w.blockOrWithdrawLotItem("lot1", "MAD-01");
    await w.blockOrWithdrawLotItem("lot2", "MAD-01");
    expect(sent("POST", "/api/lots/lot1/block").body).toEqual({ warehouse: "w1" });
    expect(sent("POST", "/api/lots/lot2/withdraw").body).toEqual({ warehouse: "w1" });
  });

  it("un lote que ya no está pide recargar", async () => {
    const { w } = await fresh();
    await expect(w.blockOrWithdrawLotItem("nada", "MAD-01")).rejects.toThrow("Recarga");
  });
});

describe("recepciones y expediciones", () => {
  it("crea una recepción con un proveedor, muelle y línea resueltos desde los datos", async () => {
    const { w } = await fresh();
    routes["POST /api/receptions"] = () => ({});
    await w.createOperation("receipt", { warehouse: "BCN-02", sku: "FS-2", qty: 7, supplier: "cartonajes", dock: "E1", asn: "A-1", carrier: "DHL", date: "2026-03-10" });
    const { body } = sent("POST", "/api/receptions");
    expect(body).toMatchObject({
      warehouse: "w2", supplier: "s1", dock: "d2", asn: "A-1", carrier: "DHL", expected_at: new Date("2026-03-10T00:00").toISOString(),
      lines: [{ product: "p2", expected_qty: 7, putaway_location: "l3" }],
    });
    expect(body!.code).toMatch(/^RC-[0-9a-f]{8}$/);
  });

  it("un proveedor nuevo se da de alta antes de la recepción", async () => {
    const { w } = await fresh();
    routes["POST /api/suppliers"] = (b) => ({ uuid: "s9", ...b });
    routes["POST /api/receptions"] = () => ({});
    await w.createOperation("receipt", { warehouse: "MAD-01", sku: "CJ-1", qty: 1, supplier: "Nuevo", dock: "E1", date: "2026-03-10" });
    expect(writes()).toEqual(["POST /api/suppliers", "POST /api/receptions"]);
    expect(sent("POST", "/api/receptions").body).toMatchObject({ supplier: "s9" });
  });

  it("confirma una recepción con lo esperado en la ubicación prevista o en la del stock", async () => {
    const { w } = await fresh();
    routes["POST /api/receptions/r1/confirm"] = () => {
      data.o1.receptions[0].status = "RECEIVED";
      return {};
    };
    routes["POST /api/receptions/r2/confirm"] = () => ({});
    await w.confirmReceipt("r1");
    await w.confirmReceipt("r2");
    expect(sent("POST", "/api/receptions/r1/confirm").body).toEqual({ lines: [{ line: "rl1", received_qty: "20.000", lot_code: "LT-9", expires_at: "2027-01-31", putaway_location: "l1" }] });
    // Sin ubicación prevista: la del stock de ese producto con más unidades.
    expect(sent("POST", "/api/receptions/r2/confirm").body).toEqual({ lines: [{ line: "rl2", received_qty: "8.000", lot_code: "", expires_at: null, putaway_location: "l2" }] });
    expect(w.getSnapshot().receipts[0].status).toBe("Confirmada");
  });

  it("registra una incidencia con su motivo", async () => {
    const { w } = await fresh();
    routes["POST /api/receptions/r1/incident"] = () => {
      Object.assign(data.o1.receptions[0], { status: "INCIDENT", incident_reason: "Falta un palé" });
      return {};
    };
    await w.reportReceiptIncident("r1", " Falta un palé ");
    expect(sent("POST", "/api/receptions/r1/incident").body).toEqual({ reason: "Falta un palé" });
    expect(w.getSnapshot().receipts[0]).toMatchObject({ status: "Incidencia", notes: "Falta un palé" });
  });

  it("lanza una ola con los pedidos pendientes del almacén", async () => {
    const { w } = await fresh();
    routes["POST /api/orders/picking-waves"] = () => [];
    await w.launchPickingWave("all");
    expect(sent("POST", "/api/orders/picking-waves").body).toEqual({ warehouse: "w1", orders: ["o1"] });
    await expect(w.launchPickingWave("BCN-02")).rejects.toThrow("No hay expediciones pendientes");
  });

  it("parte en olas de 500 los pedidos pendientes, el tope de la API", async () => {
    const { w } = await fresh();
    data.o1.orders = Array.from({ length: 1001 }, (_, i) => ({ ...data.o1.orders[0], uuid: `p${i}`, code: `P-${i}` }));
    await w.load();
    calls = [];
    routes["POST /api/orders/picking-waves"] = () => [];
    await w.launchPickingWave("all");
    const waves = calls.filter((c) => c.method === "POST" && c.path === "/api/orders/picking-waves").map((c) => c.body as { orders: string[] });
    expect(waves.map((wave) => wave.orders.length)).toEqual([500, 500, 1]);
    expect(waves.flatMap((wave) => wave.orders)).toEqual(data.o1.orders.map((o) => o.uuid));
  });

  it("avanza una orden según su estado: ola, picking y empaquetado, expedición", async () => {
    const { w } = await fresh();
    routes["POST /api/orders/picking-waves"] = () => [];
    routes["POST /api/orders/o2/picking"] = () => ({});
    routes["POST /api/orders/o2/pack"] = () => ({});
    routes["POST /api/orders/o3/ship"] = () => {
      data.o1.orders[2].status = "SHIPPED";
      return {};
    };
    await w.advanceShipment("o1");
    await w.advanceShipment("o2");
    await w.advanceShipment("o3");
    expect(sent("POST", "/api/orders/picking-waves").body).toEqual({ warehouse: "w1", orders: ["o1"] });
    expect(sent("POST", "/api/orders/o2/picking").body).toEqual({ lines: { ol2: "4.000" } });
    expect(writes().slice(1, 3)).toEqual(["POST /api/orders/o2/picking", "POST /api/orders/o2/pack"]);
    expect(w.getSnapshot().shipments.find((s) => s.id === "o3")!.status).toBe("Expedido");
    await expect(w.advanceShipment("o3")).rejects.toThrow("no admite");
  });
});

describe("traspasos", () => {
  it("crea el traspaso con los almacenes, el muelle y las ubicaciones resueltos", async () => {
    const { w } = await fresh();
    routes["POST /api/transfers"] = () => ({ uuid: "t9" });
    routes["POST /api/transfers/t9/confirm"] = () => ({});
    await w.createTransferOrder({
      originWh: "MAD-01", destWh: "BCN-02", pickupDate: "2026-03-10", carrier: "DHL", dock: "E1", vehicleType: "Camión", instructions: "Cargar",
      lines: [{ sku: "CJ-1", qty: 4, dest: "B01-1", pallet: 100, kg: 1.5 }, { sku: "FS-2", qty: 1, dest: " B01-1 ", pallet: 1, kg: 1 }],
    });
    const { body } = sent("POST", "/api/transfers");
    expect(body).toMatchObject({
      source_warehouse: "w1", target_warehouse: "w2", pickup_at: new Date("2026-03-10T00:00").toISOString(), inbound_dock: "d2", carrier: "DHL", vehicle_type: "Camión", instructions: "Cargar",
      lines: [{ product: "p1", quantity: 4, target_location: "l3" }, { product: "p2", quantity: 1, target_location: "l3" }],
    });
    expect(body!.code).toMatch(/^TR-[0-9a-f]{8}$/);
    expect(writes()).toEqual(["POST /api/transfers", "POST /api/transfers/t9/confirm"]);
  });

  it("borra el borrador si no se puede confirmar el traspaso", async () => {
    const { w } = await fresh();
    routes["POST /api/transfers"] = () => ({ uuid: "t9" });
    failing["POST /api/transfers/t9/confirm"] = [409, "Not enough stock"];
    routes["DELETE /api/transfers/t9"] = () => json({}, 204);
    await expect(w.createTransferOrder({
      originWh: "MAD-01", destWh: "BCN-02", pickupDate: "2026-03-10", carrier: "", dock: "", vehicleType: "", instructions: "", lines: [{ sku: "CJ-1", qty: 4, dest: "B01-1", pallet: 1, kg: 1 }],
    })).rejects.toThrow();
    expect(writes()).toEqual(["POST /api/transfers", "POST /api/transfers/t9/confirm", "DELETE /api/transfers/t9"]);
  });

  it("sin ubicación de destino, o con una que no existe, no llama a la API", async () => {
    const { w } = await fresh();
    const order = (dest: string) => ({
      originWh: "MAD-01", destWh: "BCN-02", pickupDate: "2026-03-10", carrier: "", dock: "", vehicleType: "", instructions: "", lines: [{ sku: "CJ-1", qty: 4, dest, pallet: 1, kg: 1 }],
    });
    await expect(w.createTransferOrder(order(""))).rejects.toThrow("Elige la ubicación de destino de CJ-1 en BCN-02.");
    await expect(w.createTransferOrder(order("Z99-9"))).rejects.toThrow("La ubicación Z99-9 de BCN-02");
    expect(writes()).toEqual([]);
  });

  it("rechaza una fecha de recogida que no es una fecha antes de llamar a la API", async () => {
    const { w } = await fresh();
    await expect(w.createTransferOrder({ originWh: "MAD-01", destWh: "BCN-02", pickupDate: "mañana", carrier: "", dock: "", vehicleType: "", instructions: "", lines: [] })).rejects.toThrow("fecha de recogida");
    expect(writes()).toEqual([]);
  });

  it("confirma, recoge y recibe según el estado", async () => {
    const { w } = await fresh();
    routes["POST /api/transfers/t1/confirm"] = () => ({});
    routes["POST /api/transfers/t2/pick-up"] = () => ({});
    routes["POST /api/transfers/t3/receive"] = () => {
      data.o1.transfers[2].status = "RECEIVED";
      return {};
    };
    await w.advanceTransferOrder("t1");
    await w.advanceTransferOrder("t2");
    await w.advanceTransferOrder("t3");
    expect(writes()).toEqual(["POST /api/transfers/t1/confirm", "POST /api/transfers/t2/pick-up", "POST /api/transfers/t3/receive"]);
    expect(w.getSnapshot().transfersList.find((t) => t.id === "t3")!.status).toBe("Recibido");
    await expect(w.advanceTransferOrder("t3")).rejects.toThrow("no admite");
  });
});

describe("recuentos", () => {
  it("empieza un recuento por el pasillo de la ubicación principal del artículo", async () => {
    const { w } = await fresh();
    routes["POST /api/cycle-counts"] = () => ({});
    await w.createOperation("count", { warehouse: "MAD-01", sku: "CJ-1", qty: 0 });
    const { body } = sent("POST", "/api/cycle-counts");
    expect(body).toMatchObject({ warehouse: "w1", aisle: "A01" });
    expect(body!.code).toMatch(/^CT-[0-9a-f]{8}$/);
  });

  it("registra las cantidades por línea y aprueba o pide un segundo conteo", async () => {
    const { w } = await fresh();
    routes["POST /api/cycle-counts/ct1/submit"] = () => ({});
    routes["POST /api/cycle-counts/ct2/approve"] = () => {
      data.o1.counts[1].status = "APPROVED";
      return {};
    };
    routes["POST /api/cycle-counts/ct2/reject"] = () => ({});
    expect(w.getSnapshot().cycleCounts[0].discrepancies.map((d) => [d.sku, d.location])).toEqual([["CJ-1", "A01-1"], ["CJ-1", "A01-2"]]);
    expect(w.getSnapshot().cycleCounts[0].discrepancies.map((d) => d.id)).toEqual(["cl1", "cl2"]);
    await w.submitCycleCount("ct1", { cl1: 9, cl2: 30 });
    expect(sent("POST", "/api/cycle-counts/ct1/submit").body).toEqual({ quantities: { cl1: 9, cl2: 30 } });
    await w.approveCycleCount("ct2");
    await w.requestRecount("ct2");
    expect(sent("POST", "/api/cycle-counts/ct2/reject").body).toEqual({ reason: "Segundo conteo solicitado" });
    expect(w.getSnapshot().cycleCounts[1].status).toBe("Aprobado");
    await expect(w.submitCycleCount("ct1", { cl1: 9 })).rejects.toThrow("Comprueba las cantidades");
  });
});

describe("personas y almacenes", () => {
  it("cambia solo los roles de almacén que han cambiado", async () => {
    const { w } = await fresh();
    routes["PUT /api/members/m2/warehouses/w2"] = () => ({});
    await w.updatePersonRoles("m2", ["Solo consulta", "Operario"]);
    expect(writes()).toEqual(["PUT /api/members/m2/warehouses/w2"]);
    expect(sent("PUT", "/api/members/m2/warehouses/w2").body).toEqual({ role: "OPERATOR" });
  });

  it("invita con el rol de la API y sin accesos a almacén", async () => {
    const { w } = await fresh();
    routes["POST /api/invitations"] = () => {
      data.o1.invitations = [{ uuid: "iv1", email: "nueva@x.es", role: "OPERATOR", grants: [], status: "PENDING", expires_at: new Date(Date.now() + 86400000).toISOString() }];
      return {};
    };
    await w.invitePerson(" nueva@x.es ", "Operario");
    expect(sent("POST", "/api/invitations").body).toEqual({ email: "nueva@x.es", role: "OPERATOR", grants: [] });
    expect(w.getSnapshot().people.at(-1)).toMatchObject({ id: "iv1", job: "Invitación pendiente" });
  });

  it("crea y edita almacenes, y los activa o desactiva", async () => {
    const { w } = await fresh();
    routes["POST /api/warehouses"] = () => ({});
    routes["PATCH /api/warehouses/w1"] = (b) => {
      if (b && "is_active" in b) data.o1.warehouses[0].is_active = false;
      return {};
    };
    await w.saveWarehouse({ code: " zaz-03 ", name: " Nave ", city: "Zaragoza" });
    expect(sent("POST", "/api/warehouses").body).toEqual({ code: "ZAZ-03", name: "Nave", city: "Zaragoza", color_index: 2 });
    await w.saveWarehouse({ code: "MAD-01", name: "Coslada 2", city: "Madrid", editingId: "w1" });
    await w.toggleWarehouseStatus("w1");
    expect(calls.filter((c) => c.method === "PATCH").map((c) => c.body)).toEqual([{ name: "Coslada 2", city: "Madrid" }, { is_active: false }]);
    expect(w.getSnapshot().warehouses[0].active).toBe(false);
  });

  it("activa o desactiva una exportación programada y bloquea o desbloquea una ubicación", async () => {
    const { w } = await fresh();
    routes["PATCH /api/scheduled-exports/e1"] = () => ({});
    routes["POST /api/locations/l1/block"] = () => ({});
    routes["POST /api/locations/l2/unblock"] = () => ({});
    await w.toggleScheduledExport("e1");
    await w.toggleLocationLock("MAD-01", "A01-1");
    await w.toggleLocationLock("MAD-01", "A01-2");
    expect(sent("PATCH", "/api/scheduled-exports/e1").body).toEqual({ enabled: false });
    expect(sent("POST", "/api/locations/l1/block").body).toEqual({ reason: "Bloqueo manual desde el mapa" });
    expect(sent("POST", "/api/locations/l2/unblock").body).toEqual({});
  });
});

describe("ajustes y datos legales", () => {
  const edit = (w: Awaited<ReturnType<typeof fresh>>["w"]) => {
    const { name, fiscalAddress, billingEmail, billingContactName, privacyContactEmail, cutoff, picking } = structuredClone(w.getSnapshot().settings);
    return { name, fiscalAddress, billingEmail, billingContactName, privacyContactEmail, cutoff, picking };
  };

  it("guarda con la versión y sin la identidad fiscal, y publica los datos que devuelve la API", async () => {
    const { w } = await fresh();
    routes["PUT /api/organization-settings"] = (b) => {
      Object.assign(data.o1.settings, { trade_name: (b as { trade_name: string }).trade_name, version: 4 });
      return {};
    };
    const input = edit(w);
    input.name = "Norvia Logística";
    input.fiscalAddress.provinceCode = "01";
    input.fiscalAddress.postalCode = "01001";
    input.cutoff = "15:30";
    input.picking = "FIFO";
    await w.saveGeneralSettings({ organizationId: "o1", expectedVersion: 3, settings: input });
    expect(sent("PUT", "/api/organization-settings").body).toEqual({
      version: 3, trade_name: "Norvia Logística", fiscal_address: "Calle 1", address_line2: "", postal_code: "01001", city: "Madrid", province: "Álava",
      billing_email: "f@x.es", billing_contact_name: "", privacy_email: "p@x.es", cutoff_time: "15:30", picking_policy: "FIFO",
    });
    expect(w.getSnapshot()).toMatchObject({ settings: { name: "Norvia Logística" }, legalProfile: { version: 4 } });
  });

  it("no llama a la API con datos que no pasan la validación", async () => {
    const { w } = await fresh();
    await expect(w.saveGeneralSettings({ organizationId: "o1", expectedVersion: 3, settings: { ...edit(w), cutoff: "25:00" } })).rejects.toThrow("hora válida");
    expect(writes()).toEqual([]);
  });

  it("un conflicto de versión llega como mensaje y no cambia el estado", async () => {
    const { w } = await fresh();
    failing["PUT /api/organization-settings"] = [409, "Los ajustes han cambiado desde que se cargaron."];
    const before = w.getSnapshot();
    await expect(w.saveGeneralSettings({ organizationId: "o1", expectedVersion: 2, settings: edit(w) })).rejects.toThrow("Los datos han cambiado");
    expect(w.getSnapshot()).toBe(before);
  });

  it("registra una solicitud de identidad normalizada o una de privacidad sin propuesta", async () => {
    const { w } = await fresh();
    routes["POST /api/legal-change-requests"] = () => ({});
    await w.requestLegalChange({ organizationId: "o1", expectedVersion: 3, kind: "identity", reason: "Cambio", proposedIdentity: { legalName: "Nueva SL", taxId: "b-12345674" } });
    await w.requestLegalChange({ organizationId: "o1", expectedVersion: 3, kind: "privacy", reason: "Revisar" });
    expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([
      { kind: "IDENTITY", reason: "Cambio", proposed: { legal_name: "Nueva SL", tax_id: "B12345674" } },
      { kind: "PRIVACY", reason: "Revisar", proposed: {} },
    ]);
    await expect(w.requestLegalChange({ organizationId: "o1", expectedVersion: 3, kind: "identity", reason: "Cambio", proposedIdentity: { legalName: "Otra", taxId: "B12345675" } })).rejects.toThrow();
  });
});

describe("borrador de traspaso", () => {
  // localStorage y sessionStorage por separado: el borrador no debe sobrevivir a la pestaña.
  const browser = () => {
    const fake = (store: Map<string, string>) => ({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v), removeItem: (k: string) => void store.delete(k) });
    const local = new Map<string, string>();
    const tab = new Map<string, string>();
    vi.stubGlobal("localStorage", fake(local));
    vi.stubGlobal("sessionStorage", fake(tab));
    return { local, tab };
  };
  const draft = (w: Awaited<ReturnType<typeof fresh>>["w"]) => ({
    originWh: "MAD-01", destWh: "BCN-02", carrier: "", vehicleType: "", pickupDate: "2026-03-10", lines: [{ ...w.getSnapshot().transferSeed[0], qty: 3 }],
  });

  it("es lo único que se guarda en el navegador y solo dura lo que la pestaña", async () => {
    const { w } = await fresh();
    const { local, tab } = browser();
    w.saveTransferDraft(draft(w));
    expect(local.size).toBe(0);
    expect([...tab.keys()]).toEqual(["estiba-transfer-draft"]);
    expect(w.restoreTransferDraft().lines).toEqual(draft(w).lines);
    w.clearTransferDraft();
    expect(tab.size).toBe(0);
  });

  it("borra al cargar el borrador antiguo que quedó en localStorage, y nada más", async () => {
    vi.resetModules();
    const { local } = browser();
    local.set("estiba-transfer-draft", JSON.stringify({ originWh: "MAD-01", destWh: "BCN-02", lines: [{ sku: "X", qty: 3 }] }));
    local.set("estiba-theme", "dark");
    await import("./warehouse");
    expect([...local.keys()]).toEqual(["estiba-theme"]);
  });

  it("otra persona en el mismo navegador no recupera el borrador", async () => {
    const { w, session } = await fresh();
    browser();
    w.saveTransferDraft(draft(w));
    routes["GET /api/me"] = () => ({ ...me(["o1"]), email: "otra@x.es" });
    await session.load();
    expect(() => w.restoreTransferDraft()).toThrow("No hay un borrador válido guardado.");
  });

  it("otra organización no recupera el borrador", async () => {
    const { w, session } = await fresh(["o1", "o2"]);
    browser();
    w.saveTransferDraft(draft(w));
    await session.selectOrganization("o2");
    await vi.waitFor(() => expect(w.getSnapshot().transferSeed).not.toHaveLength(0));
    expect(() => w.restoreTransferDraft()).toThrow("No hay un borrador válido guardado.");
  });
});

describe("configuración local", () => {
  it("el estado vacío trae los umbrales operativos y el plano por defecto, sin datos de ninguna organización", async () => {
    vi.resetModules();
    const { emptyState, normalizeSearch, lotDaysLeft } = await import("./warehouse");
    const state = emptyState();
    expect(state).toMatchObject({ warehouses: [], items: [], settings: { occupancyWarningPct: 85, occupancyCriticalPct: 95, urgentExpiryDays: 7, warningExpiryDays: 30 } });
    expect(state.settings.mapLegendRanges.occupancy.map((r) => r.label)).toEqual(["Sin existencias", "Con existencias", "Bloqueada"]);
    expect(state.defaultFloorConfig.aislesCount).toBeGreaterThan(0);
    expect(normalizeSearch("Cartón TÉRMICA")).toBe("carton termica");
    expect(lotDaysLeft("05 oct 2026", new Date(2026, 9, 30))).toBe(-25);
  });
});
