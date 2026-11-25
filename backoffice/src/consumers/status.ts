import type {
  DirectoryPerson,
  InvoiceRecord,
  OrganizationStatus,
} from "../types";

export const statusPill = (status: OrganizationStatus) =>
  ({
    Activa: "es-pill es-pill--success",
    "En prueba": "es-pill es-pill--info",
    "Cobro fallido": "es-pill es-pill--warning",
    Suspendida: "es-pill es-pill--danger",
    Baja: "es-pill",
  })[status];

export const isFailing = (i: InvoiceRecord) =>
  i.status === "Fallida" || i.status === "Reintentando";

export const invoicePill: Record<InvoiceRecord["status"], string> = {
  Pagada: "es-pill es-pill--success",
  Pendiente: "es-pill es-pill--info",
  Reintentando: "es-pill es-pill--warning",
  Fallida: "es-pill es-pill--danger",
};

export const personPill: Record<DirectoryPerson["status"], string> = {
  Activa: "es-pill es-pill--success",
  "Invitación pendiente": "es-pill",
  Bloqueada: "es-pill es-pill--danger",
};
