import type { AuditEvent, TeamAction } from "../../types";
import { organizationIds } from "./ids";
import type { OrganizationCode } from "./ids";
import { todayLong } from "./staff";

export const todayEventDay = `Hoy, ${todayLong.toLowerCase()}`;
const today = todayEventDay;
const friday = "Viernes 23 de octubre";
const thursday = "Jueves 22 de octubre";
const tuesday = "Martes 20 de octubre";

const event = (
  day: string,
  age: number,
  time: string,
  name: string,
  action: string,
  org: string,
  orgCode: OrganizationCode,
  type: AuditEvent["type"],
  mode: AuditEvent["mode"],
  extra: string,
  ticket: string,
  reason: string,
): AuditEvent => ({
  day,
  age,
  time,
  name,
  action,
  org,
  orgId: organizationIds[orgCode],
  type,
  mode,
  extra,
  ticket,
  reason,
});

export const events: AuditEvent[] = [
  event(today, 0, "12:08", "Irene Campos", "entró como soporte con la vista de Lucía Martín", "Norvia Distribución", "ORG-0412", "Soporte", "Solo lectura", "30 min, sigue abierta", "SOP-2291", "No le aparece el traspaso TR-0418 en MAD-01"),
  event(today, 0, "11:53", "Irene Campos", "restableció la verificación en dos pasos de jorge.ruiz@example.com", "Norvia Distribución", "ORG-0412", "Seguridad", "", "", "SOP-2290", "Ha cambiado de móvil"),
  event(today, 0, "10:15", "Marcos Gil", "envió un recordatorio de pago de la factura FAC-2026-1342", "Transportes Ferrán", "ORG-0466", "Cobros", "", "", "", ""),
  event(friday, 3, "17:15", "Sara Llorente", "pasó la prueba al plan Empresa, sin cambiar la fecha de fin", "Logística Duero", "ORG-0726", "Plan", "", "", "", "Quieren probar con sus 5 almacenes antes de decidir"),
  event(friday, 3, "16:40", "Irene Campos", "entró como soporte con la vista de Jorgina Sala", "Agroval Cooperativa", "ORG-0377", "Soporte", "Con cambios", "42 de 60 min, lo autorizó Sara Llorente", "SOP-2271", "Corregir el stock inicial que importaron con errores"),
  event(friday, 3, "09:05", "Marcos Gil", "suspendió la organización", "Frío Levante", "ORG-0219", "Cuenta", "", "", "", "La factura FAC-2026-1236 sigue sin pagar tras 4 intentos"),
  event(thursday, 4, "18:30", "Sara Llorente", "amplió la prueba hasta el 6 nov", "Talleres Iruña", "ORG-0731", "Plan", "", "", "", "Les falta importar el catálogo y lo harán la semana que viene"),
  event(thursday, 4, "13:20", "Irene Campos", "reenvió la invitación de jorge.p@example.com", "Mercado Hostelero del Sur", "ORG-0738", "Soporte", "", "", "SOP-2266", "No le llegó el primer correo"),
  event(tuesday, 6, "10:02", "Óscar Pita", "creó la organización en prueba hasta el 3 nov", "Conservas Arnela", "ORG-0742", "Cuenta", "", "", "", "Venta directa tras la demo del 16 oct"),
];

/* Total de los últimos 30 días: la lista de arriba son las 9 más recientes. */
export const auditTotal30Days = 64;

export const teamActions: TeamAction[] = [
  { name: "Irene Campos", action: "entró como soporte en Norvia Distribución", meta: "Solo lectura, hace 12 min", auditQuery: "SOP-2291" },
  { name: "Irene Campos", action: "restableció la verificación en dos pasos de jorge.ruiz@example.com", meta: "Hace 27 min", auditQuery: "SOP-2290" },
  { name: "Marcos Gil", action: "envió un recordatorio de pago a Transportes Ferrán", meta: "Hace 2 h", auditQuery: "Transportes Ferrán" },
  { name: "Sara Llorente", action: "pasó la prueba de Logística Duero al plan Empresa", meta: "23 oct, 17:15", auditQuery: "Logística Duero" },
];
