import type {
  BadgeTone, CountStatus, FloorConfig, LegalFieldSpec, LotStatus, MovementType, OperationalPolicy,
  ReceiptStatus, ReportPeriod, ShipmentStatus, StockStatus, VehicleType,
} from "../types";

// Configuración estática de la UI: no es dato de ninguna organización.
export const brand = { name: "Estiba" };
export const serviceLevelTargetPct = 97;

export const states: Record<
  StockStatus,
  { label: string; tone: "danger" | "warning" | "success" | "neutral" }
> = {
  out: { label: "Sin stock", tone: "danger" },
  low: { label: "Bajo mínimo", tone: "warning" },
  ok: { label: "En stock", tone: "success" },
  blocked: { label: "Bloqueado", tone: "neutral" },
};

export const movementTone: Record<MovementType, BadgeTone> = {
  Recepción: "success",
  Expedición: "primary",
  Traspaso: "neutral",
  Ajuste: "danger",
  Reubicación: "warning",
};

export const receiptTone: Record<ReceiptStatus, BadgeTone> = {
  Confirmada: "success",
  "En descarga": "primary",
  "Control de calidad": "warning",
  Programada: "neutral",
  Incidencia: "danger",
};

export const shipmentTone: Record<ShipmentStatus, BadgeTone> = {
  "Con retraso": "danger",
  "En picking": "warning",
  Empaquetado: "primary",
  Pendiente: "neutral",
  Expedido: "success",
};

export const countTone: Record<CountStatus, BadgeTone> = {
  "Pendiente de aprobar": "warning",
  "En curso": "primary",
  Programado: "neutral",
  Aprobado: "success",
};

export const statusMeta: Record<LotStatus, { label: string; tone: BadgeTone }> = {
  urgent: { label: "Caducidad urgente", tone: "warning" },
  warning: { label: "Próximo a caducar", tone: "neutral" },
  ok: { label: "Vigente", tone: "success" },
  blocked: { label: "Caducado / Bloqueado", tone: "danger" },
};

export const operationalPolicy: OperationalPolicy = {
  occupancyWarningPct: 85, occupancyCriticalPct: 95,
  coldStorageDescription: "Sí · Controlada (2 °C – 6 °C)",
  transferQuantityStep: 10, maxTransferQuantity: 99999,
};
export const reportPeriods: ReportPeriod[] = [
  { days: 7, label: "7 días" }, { days: 30, label: "30 días" }, { days: 90, label: "Trimestre" },
];
export const reportPolicy = { defaultPeriodDays: 30 };
// Motivos de merma tal como los manda la API.
export const shrinkageReasons: Record<string, string> = {
  COUNT_ERROR: "Error de recuento", DAMAGE: "Daño", LOSS: "Pérdida", OTHER: "Otro motivo", EXPIRED: "Caducado", COUNT_CORRECTION: "Corrección de recuento",
};
export const vehicleCatalog: VehicleType[] = [
  { name: "Lona tautliner (hasta 33 palés)", palletCapacity: 33 },
  { name: "Rígido plataforma (hasta 14 palés)", palletCapacity: 14 },
  { name: "Frigorífico isotermo", palletCapacity: null },
];
export const movementTypes: MovementType[] = ["Reubicación", "Ajuste", "Recepción", "Expedición", "Traspaso"];
export const pickingMethods = [{ value: "FEFO", fefo: true, label: "FEFO (primero en caducar)" }, { value: "FIFO", fefo: false, label: "FIFO (primero en entrar)" }];

export const roleDescriptions: [string, string][] = [
  [
    "Administración",
    "Todo, en todos los almacenes, incluida la configuración, las personas y la facturación.",
  ],
  [
    "Responsable",
    "Opera el almacén, aprueba ajustes y recuentos, crea traspasos y edita la distribución.",
  ],
  [
    "Operario",
    "Recibe, ubica, reubica, prepara y expide. Propone ajustes, que aprueba un responsable.",
  ],
  [
    "Solo consulta",
    "Ve stock, mapa, movimientos e informes. No puede cambiar nada.",
  ],
];

export const roleLevels = [
  "Sin acceso",
  "Solo consulta",
  "Operario",
  "Responsable",
  "Administración",
];

export const rolePolicy = { noAccess: "Sin acceso", administrator: "Administración", manager: "Responsable" };

/** Field metadata consumed by General (#46). */
export const legalRequirementsSpec = {
  reference: "Datos fiscales",
  fields: [
    { key: "name", label: "Nombre comercial", helperText: "Nombre visible de la organización; no sustituye a la razón social.", required: true, maxLength: 120 },
    { key: "legalName", label: "Razón social", helperText: "La denominación completa se modifica mediante revisión en backoffice.", required: true, maxLength: 200, readOnly: true },
    { key: "taxId", label: "NIF de la entidad", helperText: "La comprobación del control no acredita la identidad censal.", required: true, maxLength: 40, readOnly: true },
    { key: "fiscalAddress.line1", label: "Vía y número", helperText: "Admite número, s/n, polígono o paraje.", required: true, maxLength: 200 },
    { key: "fiscalAddress.line2", label: "Complemento del domicilio", required: false, maxLength: 200 },
    { key: "fiscalAddress.postalCode", label: "Código postal", required: true, maxLength: 5 },
    { key: "fiscalAddress.city", label: "Municipio", required: true, maxLength: 100 },
    { key: "fiscalAddress.provinceCode", label: "Provincia", required: true, maxLength: 2 },
    { key: "fiscalAddress.countryCode", label: "País fiscal", helperText: "Un cambio de país requiere revisión en backoffice.", required: true, maxLength: 2, readOnly: true },
    { key: "billingEmail", label: "Correo de facturación", helperText: "Un cambio queda pendiente de confirmación; el destino vigente se mantiene.", required: true, maxLength: 254, type: "email" },
    { key: "billingContactName", label: "Contacto de facturación", required: false, maxLength: 120 },
    { key: "privacyContactEmail", label: "Correo para ejercer derechos", required: true, maxLength: 254, type: "email" },
  ] as LegalFieldSpec[],
  provinces: [
    "Araba/Álava", "Albacete", "Alicante/Alacant", "Almería", "Ávila", "Badajoz", "Illes Balears", "Barcelona", "Burgos", "Cáceres", "Cádiz", "Castellón/Castelló", "Ciudad Real", "Córdoba", "A Coruña", "Cuenca", "Girona", "Granada", "Guadalajara", "Gipuzkoa", "Huelva", "Huesca", "Jaén", "León", "Lleida", "La Rioja", "Lugo", "Madrid", "Málaga", "Murcia", "Navarra", "Ourense", "Asturias", "Palencia", "Las Palmas", "Pontevedra", "Salamanca", "Santa Cruz de Tenerife", "Cantabria", "Segovia", "Sevilla", "Soria", "Tarragona", "Teruel", "Toledo", "Valencia/València", "Valladolid", "Bizkaia", "Zamora", "Zaragoza", "Ceuta", "Melilla",
  ].map((name, index) => ({ code: String(index + 1).padStart(2, "0"), name })),
  verificationLabels: { pending: "Pendiente de verificación", verified: "Identidad verificada", rejected: "Revisión necesaria" },
  privacy: {
    noticeUrl: null as string | null,
    noticeVersion: null as string | null,
    summary: "La organización gestiona el acceso de sus personas. La base legal y los plazos deben constar en su aviso de privacidad. La baja del acceso no implica borrar las facturas sujetas a conservación legal.",
  },
};

export const defaultFloorConfig: FloorConfig = {
  storageLevel: "C",
  pickingPrefix: "PK",
  aislesCount: 8,
  racksPerAisle: 20,
  pickingRows: 7,
  pickingCols: 12,
  elevationLevels: ["D", "C", "B", "A"],
  elevationModules: [10, 11, 12, 13],
  coldChamberCode: "F1",
  // Los muelles son datos de cada almacén: no hay valores por defecto.
  inboundDocks: [],
  outboundDocks: [],
  zones: {
    receptionPct: 56,
    qualityPct: 25,
    storagePct: 88,
    coldPct: 66,
    pickingPct: 79,
    expeditionPct: 45,
  },
};

export const carriersList = [
  "Rhenus Logistics",
  "DHL Supply Chain",
  "Transportes Turia",
  "Seur Industrial",
  "Andalucía Cargo",
];

export const vehicleTypesList = [
  "Lona tautliner (hasta 33 palés)",
  "Rígido plataforma (hasta 14 palés)",
  "Frigorífico isotermo",
];

// Etiquetas de la UI para los enums de la API.
export type ApiRole = "NONE" | "VIEWER" | "OPERATOR" | "MANAGER" | "ADMINISTRATOR";
export const roleLabels: Record<ApiRole, string> = {
  NONE: "Sin acceso",
  VIEWER: "Solo consulta",
  OPERATOR: "Operario",
  MANAGER: "Responsable",
  ADMINISTRATOR: "Administración",
};
export const roleFromLabel = Object.fromEntries(Object.entries(roleLabels).map(([role, label]) => [label, role])) as Record<string, ApiRole>;
export const movementTypeLabels: Record<"ENTRY" | "EXIT" | "RELOCATION" | "ADJUSTMENT" | "TRANSFER_OUT" | "TRANSFER_IN" | "COUNT_CORRECTION", MovementType> = {
  ENTRY: "Recepción", EXIT: "Expedición", RELOCATION: "Reubicación", ADJUSTMENT: "Ajuste",
  TRANSFER_OUT: "Traspaso", TRANSFER_IN: "Traspaso", COUNT_CORRECTION: "Ajuste",
};
export const receptionStatusLabels: Record<"EXPECTED" | "RECEIVED" | "INCIDENT", ReceiptStatus> = {
  EXPECTED: "Programada", RECEIVED: "Confirmada", INCIDENT: "Incidencia",
};
// CANCELLED no tiene etiqueta: la UI oculta los pedidos cancelados.
export const orderStatusLabels: Record<"PENDING" | "PICKING" | "PACKED" | "SHIPPED", ShipmentStatus> = {
  PENDING: "Pendiente", PICKING: "En picking", PACKED: "Empaquetado", SHIPPED: "Expedido",
};
// CANCELLED no tiene etiqueta: la UI oculta los traspasos cancelados.
export const transferStatusLabels: Record<"DRAFT" | "CONFIRMED" | "IN_TRANSIT" | "RECEIVED", "Sin recoger" | "En tránsito" | "En preparación" | "Recibido"> = {
  DRAFT: "En preparación", CONFIRMED: "Sin recoger", IN_TRANSIT: "En tránsito", RECEIVED: "Recibido",
};
// REJECTED no tiene etiqueta: la UI oculta los recuentos rechazados.
export const countStatusLabels: Record<"OPEN" | "PENDING_APPROVAL" | "APPROVED", CountStatus> = {
  OPEN: "En curso", PENDING_APPROVAL: "Pendiente de aprobar", APPROVED: "Aprobado",
};

// La API usa otros nombres para cuatro provincias bilingües de la lista de la interfaz.
const provinceApiNames: Record<string, string> = {
  "Araba/Álava": "Álava", "Alicante/Alacant": "Alicante", "Castellón/Castelló": "Castellón", "Valencia/València": "Valencia",
};
export const provinceToApi = (code: string) => {
  const name = legalRequirementsSpec.provinces.find((p) => p.code === code)?.name ?? "";
  return provinceApiNames[name] ?? name;
};
export const provinceFromApi = (apiName: string) =>
  legalRequirementsSpec.provinces.find((p) => (provinceApiNames[p.name] ?? p.name) === apiName)?.code ?? "";
