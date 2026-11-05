import type {
  ReportRecommendation,
  ScheduledExport,
  WarehouseBenchmark,
} from "../../types";

export const abcBreakdown = [
  {
    cls: "Clase A · Alta rotación",
    skus: "184 artículos (15 %)",
    movementsShare: "72 % de las líneas de picking",
    occupancy: "84 %",
    accuracy: "99,4 %",
    note: "Ubicados en niveles A y B de pasillos 01–03 y cabeceras PK.",
  },
  {
    cls: "Clase B · Rotación media",
    skus: "412 artículos (34 %)",
    movementsShare: "21 % de las líneas de picking",
    occupancy: "78 %",
    accuracy: "98,9 %",
    note: "Ubicados en pasillos 04–06 y niveles intermedios.",
  },
  {
    cls: "Clase C · Baja rotación",
    skus: "624 artículos (51 %)",
    movementsShare: "7 % de las líneas de picking",
    occupancy: "69 %",
    accuracy: "98,1 %",
    note: "Reserva en niveles C y D; candidatos a compactación trimestral.",
  },
];

export const shrinkageReasons = [
  {
    reason: "Rotura o aplastamiento en manipulación",
    incidents: 14,
    units: -48,
    value: "412,80 €",
    warehouse: "MAD-01",
  },
  {
    reason: "Caducidad en cámara de frío",
    incidents: 4,
    units: -24,
    value: "680,00 €",
    warehouse: "BCN-02",
  },
  {
    reason: "Diferencia en recuento cíclico",
    incidents: 7,
    units: -19,
    value: "194,50 €",
    warehouse: "MAD-01",
  },
  {
    reason: "Merma en recepción de proveedor",
    incidents: 3,
    units: -12,
    value: "108,20 €",
    warehouse: "SVQ-04",
  },
];

export const reportRotationByPeriod: Record<7 | 30 | 90, string> = {
  7: "18,5 días",
  30: "19,2 días",
  90: "21,0 días",
};

export const defaultReportMetrics = {
  serviceLevelTargetPct: 97,
  serviceLevelNote: "Objetivo de nivel de servicio: 97,0 %",
  rotationNote: "−1,4 días respecto al periodo anterior",
  defaultAccuracyPct: "99,1 %",
  defaultAuditedLocations: 142,
  defaultUnitCost: 1.45,
  defaultShrinkageFallback: "1.395,50 €",
  defaultShrinkageNote: "0,05 % sobre el valor total del inventario",
};

export const warehouseBenchmarks: Record<string, WarehouseBenchmark> = {
  "MAD-01": { receptionTime: "38 min", productivity: "42 líneas/h" },
  "BCN-02": { receptionTime: "42 min", productivity: "38 líneas/h" },
  "VLC-03": { receptionTime: "35 min", productivity: "40 líneas/h" },
  "SVQ-04": { receptionTime: "48 min", productivity: "34 líneas/h" },
};

export const reportRecommendations: ReportRecommendation[] = [
  {
    id: "rec-svq-bcn",
    title: "Reequilibrio de stock entre BCN-02 y SVQ-04",
    detail:
      "SVQ-04 opera al 96 % de ocupación pero sufre roturas de stock en embalaje de alta rotación. Compactar 140 palés de Clase C liberaría espacio para el traspaso desde BCN-02.",
  },
  {
    id: "rec-mad-wave",
    title: "Adelanto de ola de picking de las 11:30 en MAD-01",
    detail:
      "El 70 % de los retrasos sobre el corte de las 13:00 se concentran en pedidos recibidos entre las 11:00 y las 12:00.",
  },
];

export const initialScheduledExports: ScheduledExport[] = [
  {
    id: "exp-daily-stock",
    title: "Cierre diario de stock valorado",
    schedule: "Lunes a viernes, 20:00",
    format: "CSV",
    active: true,
  },
  {
    id: "exp-weekly-shrinkage",
    title: "Resumen semanal de mermas y caducidades",
    schedule: "Viernes, 14:00",
    format: "PDF / CSV",
    active: true,
  },
  {
    id: "exp-monthly-docks",
    title: "Productividad de muelles y transportistas",
    schedule: "Mensual, día 1",
    format: "CSV",
    active: false,
  },
];
