import type { InvoiceRecord } from "../../types";
import { organizationIds } from "./ids";
import type { OrganizationCode } from "./ids";

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];

/* «27 oct» -> «2026-10-27». */
const iso = (label: string) => {
  const [day, month] = label.split(" ");
  return `2026-${String(MONTHS.indexOf(month) + 1).padStart(2, "0")}-${day.padStart(2, "0")}`;
};

const invoice = (
  code: string,
  date: string,
  org: string,
  orgCode: OrganizationCode,
  orgNote: string,
  amount: number,
  status: InvoiceRecord["status"],
  reason = "",
  attempts = 0,
  next = "",
  note = "",
): InvoiceRecord => ({
  id: `00000000-0000-4000-9000-${code.replace(/\D/g, "").slice(-12).padStart(12, "0")}`,
  code,
  date,
  org,
  orgId: organizationIds[orgCode],
  orgNote,
  amount,
  status,
  reason,
  attempts,
  next,
  nextOn: next ? iso(next) : null,
  note,
});

export const invoices: InvoiceRecord[] = [
  invoice("FAC-2026-1388", "20 oct", "Química Nervión", "ORG-0484", "Profesional", 180.29, "Reintentando", "Fondos insuficientes", 1, "27 oct"),
  invoice("FAC-2026-1342", "14 oct", "Transportes Ferrán", "ORG-0466", "Básico", 59.29, "Reintentando", "Tarjeta caducada", 2, "28 oct", "Recordatorio enviado hoy"),
  invoice("FAC-2026-1401", "22 oct", "Bodegas Ribera Alta", "ORG-0198", "Profesional", 180.29, "Reintentando", "Rechazada por el banco", 1, "29 oct"),
  invoice("FAC-2026-1351", "16 oct", "Papelera del Turia", "ORG-0326", "Empresa", 543.29, "Reintentando", "Domiciliación devuelta", 2, "30 oct"),
  invoice("FAC-2026-1236", "21 sep", "Frío Levante", "ORG-0219", "Suspendida desde el 23 oct", 180.29, "Fallida", "Fondos insuficientes", 4, "", "Recordatorio enviado el 13 oct"),
  invoice("FAC-2026-1088", "11 ago", "Distribuciones Alcor", "ORG-0184", "De baja desde el 11 oct", 59.29, "Fallida", "Tarjeta cancelada", 4),
  invoice("FAC-2026-1412", "24 oct", "Agroval Cooperativa", "ORG-0377", "Profesional", 180.29, "Pendiente"),
  invoice("FAC-2026-1415", "25 oct", "Farmadist Noroeste", "ORG-0341", "Empresa", 543.29, "Pendiente"),
  invoice("FAC-2026-1331", "12 oct", "Norvia Distribución", "ORG-0412", "Empresa", 543.29, "Pagada"),
  invoice("FAC-2026-1298", "3 oct", "Agroval Cooperativa", "ORG-0377", "Profesional", 180.29, "Pagada"),
];
