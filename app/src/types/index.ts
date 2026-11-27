export type StockStatus = "out" | "low" | "ok" | "blocked";

export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "primary";

export interface InventoryItem {
  // uuid del producto (no del stock-item: ver warehouse.ts).
  id: string;
  sku: string;
  name: string;
  cat: string;
  loc: string;
  more: number;
  disp: number;
  res: number;
  min: number;
  max: number;
  st: StockStatus;
  o: [number, number, number];
  ean: string;
  unitCost?: number;
  imageUrl?: string;
}

export interface WarehouseSummary {
  id: string;
  code: string;
  n: number;
  name: string;
  city: string;
  locs: string;
  occ: number;
  shipped: number;
  packed: number;
  picking: number;
  pending: number;
  late: number;
  rec: string;
  low: number;
  out: number;
  active?: boolean;
}

export interface TransferLine {
  sku: string;
  name: string;
  avail: number;
  min: number;
  qty: number;
  dest: string;
  destStock?: number;
  destMin?: number;
  pallet: number;
  kg: number;
}

export type MovementType =
  | "Recepción"
  | "Expedición"
  | "Traspaso"
  | "Ajuste"
  | "Reubicación";

export interface MovementRecord {
  id: string;
  time: string;
  date: string;
  warehouse: string;
  type: MovementType;
  sku: string;
  itemName: string;
  qty: number;
  origin: string;
  destination: string;
  operator: string;
  reference: string;
  lot?: string;
  note?: string;
}

export type LotStatus = "urgent" | "warning" | "ok" | "blocked";

export interface LotRecord {
  id: string;
  lot: string;
  sku: string;
  itemName: string;
  category: string;
  warehouse: string;
  zone: string;
  location: string;
  qty: number;
  reserved: number;
  receivedDate: string;
  expiryDate: string;
  daysLeft: number;
  status: LotStatus;
  supplier: string;
  coldChain: boolean;
  // Retención abierta del lote: sin ella no se puede liberar.
  assignmentId?: string;
}

export type ReceiptStatus =
  | "En descarga"
  | "Control de calidad"
  | "Programada"
  | "Incidencia"
  | "Confirmada";

export interface ReceiptOrder {
  id: string;
  code: string;
  supplier: string;
  warehouse: string;
  dock: string;
  eta: string;
  status: ReceiptStatus;
  linesReceived: number;
  linesExpected: number;
  unitsReceived: number;
  unitsExpected: number;
  operator: string;
  asn: string;
  carrier: string;
  notes?: string;
  lines: {
    sku: string;
    name: string;
    expected: number;
    received: number;
    destLoc: string;
  }[];
}

export type ShipmentStatus =
  | "Con retraso"
  | "En picking"
  | "Empaquetado"
  | "Pendiente"
  | "Expedido";

export interface ShipmentOrder {
  id: string;
  code: string;
  customer: string;
  destinationCity: string;
  warehouse: string;
  dock: string;
  carrier: string;
  cutoff: string;
  status: ShipmentStatus;
  linesCount: number;
  units: number;
  pallets: number;
  weightKg: number;
  operator: string;
  service: string;
  notes?: string;
}

export type CountStatus =
  | "Pendiente de aprobar"
  | "En curso"
  | "Programado"
  | "Aprobado";

export interface CycleCount {
  id: string;
  code: string;
  warehouse: string;
  zone: string;
  scope: string;
  status: CountStatus;
  operator: string;
  startedAt: string;
  locationsTotal: number;
  locationsCounted: number;
  netDiff: number;
  discrepancies: {
    id: string;
    sku: string;
    name: string;
    location: string;
    expected: number;
    counted: number;
    diff: number;
  }[];
}

export interface TransferRecord {
  id: string;
  lines?: { sku: string; qty: number; location: string }[];
  code: string;
  origin: string;
  destination: string;
  status: "Sin recoger" | "En tránsito" | "En preparación" | "Recibido";
  scheduledDate: string;
  carrier: string;
  dock?: string;
  vehicleType?: string;
  instructions?: string;
  pallets: number;
  units: number;
  linesCount: number;
  createdBy: string;
}

export interface FloorConfig {
  storageLevel: string;
  pickingPrefix: string;
  aislesCount: number;
  racksPerAisle: number;
  pickingRows: number;
  pickingCols: number;
  elevationLevels: string[];
  elevationModules: number[];
  coldChamberCode: string;
  inboundDocks: string[];
  outboundDocks: string[];
  zones: {
    receptionPct: number;
    qualityPct: number;
    storagePct: number;
    coldPct: number;
    pickingPct: number;
    expeditionPct: number;
  };
}

export interface ScheduledExport {
  id: string;
  title: string;
  schedule: string;
  format: string;
  active: boolean;
}

export interface PlanSummary {
  name: string;
  description: string;
  status: string;
  maxWarehouses: number;
  maxPeople: number;
  activePeopleCount: number;
}

export interface LegalFieldSpec {
  key: string;
  label: string;
  helperText?: string;
  required: boolean;
  maxLength: number;
  readOnly?: boolean;
  type?: "email";
}

export interface SessionState {
  organizationPermissions: Record<string, { manageGeneralSettings: boolean; readOnlySupport: boolean }>;
  user: import("../ui").ShellUser & { firstName: string; lastName: string };
  activeOrgId: string;
  organizations: import("../ui").ShellOrganization[];
  brand: import("../ui").BrandConfig;
  invitations: { id: string; organization: string; role: string }[];
  // Falso hasta que /api/me responde: evita mostrar el selector vacío mientras carga.
  loaded: boolean;
}

export interface OperationalPolicy {
  occupancyWarningPct: number;
  occupancyCriticalPct: number;
  coldStorageDescription: string;
  transferQuantityStep: number;
  maxTransferQuantity: number;
}

export interface MapLegendRange { label: string; token: string }
export interface MapLegendRanges {
  occupancy: MapLegendRange[];
  abc: MapLegendRange[];
  alerts: MapLegendRange[];
}

export interface WarehouseSettings {
  fefo: boolean;
  name: string;
  legalName: string;
  taxId: string;
  address: string;
  cutoff: string;
  picking: string;
  occupancyWarningPct: number;
  occupancyCriticalPct: number;
  urgentExpiryDays: number;
  warningExpiryDays: number;
  mapLegendRanges: MapLegendRanges;
}

export interface VehicleType { name: string; palletCapacity: number | null }
export interface ReportPeriod { days: number; label: string }

// Analítica de informes: los almacenes van por uuid; el motivo de merma, tal como lo manda la API.
export interface Analytics {
  days: number;
  rotationDays: number | null;
  abc: { cls: string; products: number; exitLinesPct: number; locations: number; accuracyPct: number | null }[];
  shrinkage: { reason: string; warehouse: string; incidents: number; units: number; value: number }[];
  warehouses: Record<string, { receptionDelayMinutes: number | null; shipped: number; shippedPerDay: number }>;
}
export interface Person { id: string; name: string; job: string; role: string; wh: string[]; last: string }
