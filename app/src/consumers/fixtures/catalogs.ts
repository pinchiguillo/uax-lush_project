import type { StockStatus, MovementType, BadgeTone, ReceiptStatus, ShipmentStatus, CountStatus, LotStatus } from "../../types";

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


