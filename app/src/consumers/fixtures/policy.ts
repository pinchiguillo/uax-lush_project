import type { OperationalPolicy, ReportPeriod, VehicleType, MovementType } from "../../types";
export const operationalPolicy: OperationalPolicy = {
  occupancyWarningPct: 85, occupancyCriticalPct: 95,
  urgentExpiryDays: 7, warningExpiryDays: 30,
  coldStorageDescription: "Sí · Controlada (2 °C – 6 °C)",
  transferQuantityStep: 10, maxTransferQuantity: 99999,
};
export const reportPeriods: ReportPeriod[] = [
  { days: 7, label: "7 días" }, { days: 30, label: "30 días" }, { days: 90, label: "Trimestre" },
];
export const reportPolicy = { defaultPeriodDays: 30, abcSchedule: "La reclasificación ABC se calcula cada lunes según las salidas de las últimas 8 semanas" };
export const vehicleCatalog: VehicleType[] = [
  { name: "Lona tautliner (hasta 33 palés)", palletCapacity: 33 },
  { name: "Rígido plataforma (hasta 14 palés)", palletCapacity: 14 },
  { name: "Frigorífico isotermo", palletCapacity: null },
];
export const movementTypes: MovementType[] = ["Reubicación", "Ajuste", "Recepción", "Expedición", "Traspaso"];
export const pickingMethods = [{ value: "FEFO", fefo: true, label: "FEFO (primero en caducar)" }, { value: "FIFO", fefo: false, label: "FIFO (primero en entrar)" }];
