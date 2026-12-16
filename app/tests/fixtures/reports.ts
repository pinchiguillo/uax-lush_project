import type { ScheduledExport } from "../../src/types";

export const defaultReportMetrics = {
  serviceLevelNote: "Objetivo de nivel de servicio: 97,0 %",
};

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
