/* De lo que manda la API del backoffice (backend/staff/*.py) a los tipos de presentación.
   Todo son funciones puras: lo que depende de la hora recibe `now`. */
import { isNearLimit } from "./filters";
import type {
  AccountManager,
  AuditEvent,
  BillingDetails,
  DashboardFixture,
  DirectoryPerson,
  InvoiceRecord,
  OrganizationActivity,
  OrganizationCatalog,
  OrganizationNote,
  OrganizationProfile,
  OrganizationRecord,
  OrganizationStatus,
  PersonOrganization,
  PlanName,
  Preferences,
  StaffUser,
  TeamAction,
  ThemePreference,
} from "../types";
import type {
  SupportClientView,
  SupportDuration,
  SupportSession,
} from "../types/support";

/* ---- Formas de la API (solo los campos que se usan) ---- */

export interface ApiUser {
  uuid: string;
  name: string;
  email: string;
}

export interface ApiOrganization {
  uuid: string;
  code: string;
  name: string;
  plan: string;
  status: string;
  trial_ends_on: string | null;
  account_manager: ApiUser | null;
  payment_method: string;
  created_at: string;
  last_access_at: string | null;
  usage: { warehouses: number; max_warehouses: number; people: number; max_people: number };
  settings: {
    legal_name: string;
    tax_id: string;
    fiscal_address: string;
    postal_code: string;
    city: string;
    province: string;
    billing_email: string;
    version: number;
  } | null;
  transfer: {
    to: ApiUser;
    requested_by: ApiUser;
    reason: string;
    requested_at: string;
    deadline: string;
  } | null;
}

export interface ApiOrganizationDetail extends ApiOrganization {
  members: { uuid: string; name: string; email: string; role: string }[];
  warehouses: {
    uuid: string;
    code: string;
    name: string;
    city: string;
    color_index: number;
    locations: number;
    occupancy_pct: number;
  }[];
}

export interface ApiPerson {
  uuid: string;
  name: string;
  email: string;
  status: string;
  date_joined: string;
  last_access_at: string | null;
  memberships: {
    organization: string;
    organization_name: string;
    role: string;
    warehouses: { code: string; color_index: number; role: string }[];
  }[];
}

/* null: Cognito no ha respondido. */
export interface ApiCognito {
  enabled: boolean;
  status: string;
  mfa: string[];
}

export interface ApiInvitation {
  uuid: string;
  organization: string;
  organization_name: string;
  email: string;
  role: string;
  expires_at: string;
  created_at: string;
}

export interface ApiInvoice {
  uuid: string;
  code: string;
  organization: string;
  organization_name: string;
  organization_code: string;
  issued_on: string;
  amount: string;
  status: string;
  failure_reason: string;
  attempts: number;
  next_attempt_on: string | null;
  note: string;
}

export interface ApiAuditEvent {
  uuid: string;
  seq: number;
  occurred_at: string;
  actor: { uuid: string; name: string } | null;
  organization: string | null;
  organization_name: string | null;
  type: string | null;
  action: string;
  target_ref: string;
  reason: string;
  ticket: string;
  person: ApiUser | null;
  support: { minutes: number; active: boolean } | null;
}

export interface ApiMe extends ApiUser {
  roles: string[];
  preferences: {
    theme: string;
    search_organizations: boolean;
    search_people: boolean;
    search_invoices: boolean;
  };
}

export interface ApiNote {
  uuid: string;
  author: { name: string };
  text: string;
  created_at: string;
}

export interface ApiSupportSession {
  uuid: string;
  organization: string;
  person: string;
  reason: string;
  minutes: number;
  started_at: string;
  ends_at: string;
  active: boolean;
}

export interface ApiSupportClient {
  role: string;
  warehouses: {
    code: string;
    name: string;
    city: string;
    color_index: number;
    role: string;
    occupancy_pct: number;
    occupancy_warning_pct: number;
  }[];
  alerts: { open: number; critical: number };
  activity: { action: string; occurred_at: string; warehouse: string | null }[];
}

export interface ApiCatalog {
  plans: { code: string; warehouses: number; people: number; price: number }[];
  provinces: string[];
  trial_days: number;
  owner_transfer_days: number;
  support_minutes: number[];
  account_managers: ApiUser[];
}

/* ---- Fechas ---- */

const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const MONTHS_LONG = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];
const WEEKDAYS = ["domingo", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado"];

/* Un «2026-10-26» sin hora es un día del calendario y no medianoche UTC. */
function parse(iso: string): Date {
  const day = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  return day ? new Date(+day[1], +day[2] - 1, +day[3]) : new Date(iso);
}

const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());
const daysBetween = (from: Date, to: Date) =>
  Math.round((startOfDay(to).getTime() - startOfDay(from).getTime()) / 86_400_000);

/* «26 oct» */
export function dayLabel(iso: string): string {
  const d = parse(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]}`;
}

/* «12 mar 2025» */
export function dateLabel(iso: string): string {
  return `${dayLabel(iso)} ${parse(iso).getFullYear()}`;
}

/* «Hace 5 min», «Hace 3 h», «22 oct» (con año si es de otro) o «Sin actividad». */
export function relative(iso: string | null, now: Date): string {
  if (!iso) return "Sin actividad";
  const minutes = Math.max(0, Math.floor((now.getTime() - parse(iso).getTime()) / 60_000));
  if (minutes < 60) return `Hace ${Math.max(1, minutes)} min`;
  if (minutes < 24 * 60) return `Hace ${Math.floor(minutes / 60)} h`;
  return parse(iso).getFullYear() === now.getFullYear() ? dayLabel(iso) : dateLabel(iso);
}

/* «Hoy, lunes 26 de octubre» o «Viernes 23 de octubre». */
export function dayHeading(iso: string, now: Date): string {
  const d = parse(iso);
  const text = `${WEEKDAYS[d.getDay()]} ${d.getDate()} de ${MONTHS_LONG[d.getMonth()]}`;
  return daysBetween(d, now) === 0 ? `Hoy, ${text}` : text[0].toUpperCase() + text.slice(1);
}

const clock = (iso: string) => {
  const d = parse(iso);
  return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
};

/* ---- Etiquetas ---- */

const PLANS: Record<string, PlanName> = {
  BASIC: "Básico",
  PROFESSIONAL: "Profesional",
  ENTERPRISE: "Empresa",
};
export const planLabel = (code: string): PlanName => PLANS[code] ?? (code as PlanName);
export const planCode = (label: string) =>
  Object.keys(PLANS).find((code) => PLANS[code] === label) ?? label;

const STATUSES: Record<string, OrganizationStatus> = {
  TRIAL: "En prueba",
  ACTIVE: "Activa",
  PAYMENT_FAILED: "Cobro fallido",
  SUSPENDED: "Suspendida",
  CLOSED: "Baja",
};
export const statusLabel = (code: string) => STATUSES[code] ?? (code as OrganizationStatus);

const ROLES: Record<string, string> = {
  ADMINISTRATOR: "Administración",
  MANAGER: "Responsable",
  OPERATOR: "Operario",
  VIEWER: "Solo consulta",
  NONE: "Sin acceso",
};
export const roleLabel = (code: string) => ROLES[code] ?? code;

const STAFF_ROLES: Record<string, string> = {
  "staff:admin": "Administración",
  "staff:billing": "Cobros",
  "staff:support": "Soporte",
};

const INVOICE_STATUSES: Record<string, InvoiceRecord["status"]> = {
  FAILED: "Fallida",
  RETRYING: "Reintentando",
  PENDING: "Pendiente",
  PAID: "Pagada",
};

const AUDIT_TYPES: Record<string, AuditEvent["type"]> = {
  SUPPORT: "Soporte",
  SECURITY: "Seguridad",
  BILLING: "Cobros",
  PLAN: "Plan",
  ACCOUNT: "Cuenta",
};

/* El color del almacén cicla entre los 4 tonos del diseño. */
export const tone = (colorIndex: number) => ((colorIndex % 4) + 1) as 1 | 2 | 3 | 4;

/* ---- Organizaciones ---- */

export function adaptOrganization(o: ApiOrganization, now: Date): OrganizationRecord {
  const s = o.settings;
  const billingDetails: BillingDetails = {
    legalName: s?.legal_name ?? "",
    cif: s?.tax_id ?? "",
    address: s?.fiscal_address ?? "",
    postalCode: s?.postal_code ?? "",
    city: s?.city ?? "",
    province: s?.province ?? "",
    email: s?.billing_email ?? "",
    paymentMethod: o.payment_method,
  };
  return {
    id: o.uuid,
    code: o.code,
    name: o.name,
    cif: billingDetails.cif,
    plan: planLabel(o.plan),
    planNote:
      o.status === "TRIAL" && o.trial_ends_on ? `Prueba hasta el ${dayLabel(o.trial_ends_on)}` : "",
    status: statusLabel(o.status),
    warehouses: o.usage.warehouses,
    maxWh: o.usage.max_warehouses,
    people: o.usage.people,
    maxPeople: o.usage.max_people,
    joined: dateLabel(o.created_at),
    last: relative(o.last_access_at, now),
    owner: o.account_manager?.name ?? "Sin gestor",
    ownerId: o.account_manager?.uuid ?? "",
    province: billingDetails.province,
    // 1 es la versión con la que el servidor crea los settings que faltan.
    version: s?.version ?? 1,
    trialEndsOn: o.trial_ends_on,
    billingDetails,
    transfer: o.transfer
      ? {
          to: o.transfer.to.name,
          requestedBy: o.transfer.requested_by.name,
          reason: o.transfer.reason,
          requestedOn: dayLabel(o.transfer.requested_at),
          deadline: dayLabel(o.transfer.deadline),
        }
      : undefined,
  };
}

/* Perfil de la ficha. Sin sector, artículos, estado de cobro ni personas por almacén: la API no los da. */
export function adaptProfile(
  d: ApiOrganizationDetail,
  events: ApiAuditEvent[],
  now: Date,
): OrganizationProfile {
  const admin = d.members.find((m) => m.role === "ADMINISTRATOR");
  const warehouses = d.warehouses.map((w) => ({
    code: w.code,
    tone: tone(w.color_index),
    name: w.name,
    city: w.city,
    locations: w.locations,
    occupancy: w.occupancy_pct,
  }));
  return {
    warehouses,
    contact: admin && { name: admin.name, role: roleLabel(admin.role), email: admin.email },
    supportPeople: d.members.map((m) => ({ id: m.uuid, label: `${m.name}, ${roleLabel(m.role)}` })),
    activity: events.map((e) => adaptActivity(e, now)),
  };
}

function adaptActivity(e: ApiAuditEvent, now: Date): OrganizationActivity {
  const meta = [e.reason.replace(/\.+$/, ""), relative(e.occurred_at, now)].filter(Boolean);
  return {
    who: e.actor?.name ?? "Estiba",
    staffIcon: e.support ? "eye" : undefined,
    text: [` ${auditPhrase(e)}`],
    meta: meta.join(". "),
  };
}

/* ---- Personas ---- */

const MFA: Record<string, string> = {
  SOFTWARE_TOKEN_MFA: "Activa, con app de autenticación",
  SMS_MFA: "Activa, por SMS",
};

/* `cognito` undefined: todavía cargando; null: Cognito no ha respondido. */
export function adaptMfa(cognito: ApiCognito | null | undefined): string {
  if (cognito === undefined) return "Cargando…";
  if (cognito === null) return "No disponible";
  return cognito.mfa.map((m) => MFA[m]).find(Boolean) ?? "Sin activar";
}

export type PersonRow = DirectoryPerson;

export function adaptPerson(
  p: ApiPerson,
  now: Date,
  cognito?: ApiCognito | null,
): PersonRow {
  const blocked = p.status === "BLOCKED";
  const orgs: PersonOrganization[] = p.memberships.map((m) => ({
    name: m.organization_name,
    orgId: m.organization,
    role: roleLabel(m.role),
    warehouses: m.warehouses.map((w) => ({
      code: w.code,
      tone: tone(w.color_index),
      role: roleLabel(w.role),
    })),
    note: m.role === "ADMINISTRATOR" ? "En todos los almacenes" : "",
  }));
  return {
    id: p.uuid,
    name: p.name,
    email: p.email,
    status: blocked ? "Bloqueada" : "Activa",
    last: relative(p.last_access_at, now),
    joined: dateLabel(p.date_joined),
    mfa: adaptMfa(cognito),
    orgs,
    alert: blocked ? { tone: "danger", title: "Acceso bloqueado", text: "" } : undefined,
    action: blocked
      ? { label: "Desbloquear", primary: true, kind: "unblock" }
      : { label: "Enviar enlace de contraseña", kind: "password-link" },
  };
}

/* Una fila por invitación: la misma persona puede estar invitada a varias organizaciones. */
export function adaptInvitation(i: ApiInvitation): PersonRow {
  return {
    id: i.uuid,
    name: "",
    email: i.email,
    status: "Invitación pendiente",
    last: "Nunca",
    joined: `Invitado el ${dateLabel(i.created_at)}`,
    mfa: "",
    orgs: [
      {
        name: i.organization_name,
        orgId: i.organization,
        role: roleLabel(i.role),
        warehouses: [],
        note: `Caduca el ${dateLabel(i.expires_at)}`,
      },
    ],
    alert: { tone: "", title: "Invitación pendiente", text: "" },
    action: { label: "Reenviar invitación", kind: "resend-invite" },
  };
}

/* ---- Facturas ---- */

export function adaptInvoice(i: ApiInvoice): InvoiceRecord {
  return {
    id: i.uuid,
    code: i.code,
    date: dayLabel(i.issued_on),
    org: i.organization_name,
    orgId: i.organization,
    orgNote: i.organization_code,
    amount: Number(i.amount),
    reason: i.failure_reason,
    note: i.note,
    attempts: i.attempts,
    next: i.next_attempt_on ? dayLabel(i.next_attempt_on) : "",
    nextOn: i.next_attempt_on,
    status: INVOICE_STATUSES[i.status] ?? "Pendiente",
  };
}

/* ---- Auditoría ---- */

/* La frase de la acción, sin el sujeto ni la organización. */
export function auditPhrase(e: ApiAuditEvent): string {
  const email = e.person?.email ?? "";
  switch (e.action) {
    case "account.organization_created":
      return "creó la organización";
    case "plan.changed": {
      const [from, to] = e.target_ref.split(">");
      return `cambió el plan de ${planLabel(from)} a ${planLabel(to)}`;
    }
    case "account.billing_details_updated":
      return "actualizó los datos de facturación";
    case "account.owner_transfer_requested":
      return "solicitó el traspaso de la cuenta";
    case "account.owner_transfer_cancelled":
      return "canceló el traspaso de la cuenta";
    case "account.suspended":
      return "suspendió la organización";
    case "account.export_requested":
      return "descargó los datos de la organización";
    case "account.legal_change_approved":
      return "aprobó un cambio de datos legales";
    case "account.legal_change_rejected":
      return "rechazó un cambio de datos legales";
    case "account.channel_secret_set":
      return "configuró el secreto de una integración";
    case "security.mfa_reset":
      return `restableció la verificación en dos pasos de ${email}`;
    case "security.sessions_closed":
      return `cerró las sesiones de ${email}`;
    case "security.password_reset":
      return `envió un enlace de contraseña a ${email}`;
    case "security.blocked":
      return `bloqueó el acceso de ${email}`;
    case "security.unblocked":
      return `desbloqueó el acceso de ${email}`;
    case "invitation.resend":
      return "reenvió una invitación";
    case "support.session_started":
      return `entró como soporte con la vista de ${e.person?.name ?? ""}`;
    case "support.session_ended":
      return `terminó la sesión de soporte con la vista de ${e.person?.name ?? ""}`;
    case "staff.granted":
      return `dio el rol ${e.target_ref}`;
    case "staff.revoked":
      return `quitó el rol ${e.target_ref}`;
    default:
      return e.action;
  }
}

export function adaptAuditEvent(e: ApiAuditEvent, now: Date): AuditEvent {
  return {
    name: e.actor?.name ?? "Estiba",
    action: auditPhrase(e),
    org: e.organization_name ?? "",
    orgId: e.organization ?? "",
    type: AUDIT_TYPES[e.type ?? ""] ?? "Cuenta",
    day: dayHeading(e.occurred_at, now),
    time: clock(e.occurred_at),
    age: daysBetween(parse(e.occurred_at), now),
    // Las sesiones de soporte son siempre de solo lectura.
    mode: e.support ? "Solo lectura" : "",
    extra: e.support ? `${e.support.minutes} min${e.support.active ? ", sigue abierta" : ""}` : "",
    ticket: e.ticket,
    reason: e.reason,
  };
}

export function adaptTeamAction(e: ApiAuditEvent, now: Date): TeamAction {
  const when = relative(e.occurred_at, now);
  return {
    name: e.actor?.name ?? "Estiba",
    action: e.organization_name ? `${auditPhrase(e)} en ${e.organization_name}` : auditPhrase(e),
    meta: e.support ? `Solo lectura, ${when.toLowerCase()}` : when,
    auditQuery: e.ticket || e.organization_name || e.person?.email || "",
  };
}

/* ---- Notas y soporte ---- */

export const adaptNote = (n: ApiNote): OrganizationNote => ({
  author: n.author.name,
  date: dayLabel(n.created_at),
  text: n.text,
});

export function adaptSupportSession(
  s: ApiSupportSession,
  person: string,
): SupportSession {
  return {
    id: s.uuid,
    orgId: s.organization,
    personId: s.person,
    person,
    minutes: s.minutes,
    startedAt: s.started_at,
    endsAt: s.ends_at,
    active: s.active,
    reason: s.reason,
  };
}

/* La actividad del cliente llega como códigos de acción de la app: se muestran tal cual. */
export function adaptSupportClient(c: ApiSupportClient, now: Date): SupportClientView {
  const warehouses = c.warehouses.map((w) => ({
    code: w.code,
    tone: tone(w.color_index),
    name: w.name,
    city: w.city,
    role: roleLabel(w.role),
    occupancy: Math.round(w.occupancy_pct),
    warningPct: w.occupancy_warning_pct,
  }));
  return {
    role: roleLabel(c.role),
    warehouses,
    alerts: c.alerts,
    activity: c.activity.map((a) => {
      const wh = warehouses.find((w) => w.code === a.warehouse);
      return {
        who: "",
        text: [a.action, ...(wh ? [" en ", { warehouse: wh.code, tone: wh.tone }] : [])],
        meta: relative(a.occurred_at, now),
      };
    }),
  };
}

/* ---- Usuario, catálogo, Inicio ---- */

export function adaptMe(me: ApiMe): { staff: StaffUser; preferences: Preferences } {
  const p = me.preferences;
  return {
    staff: {
      id: me.uuid,
      name: me.name,
      email: me.email,
      roles: me.roles,
      role: Object.keys(STAFF_ROLES)
        .filter((r) => me.roles.includes(r))
        .map((r) => STAFF_ROLES[r])
        .join(", "),
    },
    preferences: {
      theme: p.theme as ThemePreference,
      search: {
        organizations: p.search_organizations,
        people: p.search_people,
        invoices: p.search_invoices,
      },
    },
  };
}

export function adaptCatalog(c: ApiCatalog, now: Date) {
  const end = new Date(now);
  end.setDate(end.getDate() + c.trial_days);
  const organizationCatalog: OrganizationCatalog = {
    plans: c.plans.map((p) => ({ name: planLabel(p.code), warehouses: p.warehouses, people: p.people, price: p.price })),
    provinces: c.provinces,
    trialEnds: dayLabel(end.toISOString()),
  };
  const accountManagers: AccountManager[] = c.account_managers.map((m) => ({
    id: m.uuid,
    name: m.name,
    email: m.email,
  }));
  const supportDurations: SupportDuration[] = c.support_minutes.map((minutes) => ({
    minutes,
    label: minutes === 60 ? "1 h" : `${minutes} min`,
  }));
  return {
    organizationCatalog,
    accountManagers,
    ownerTransferDays: c.owner_transfer_days,
    supportDurations,
  };
}

/* Los indicadores de Inicio, de las mismas listas que Organizaciones y Cobros. */
export function buildDashboard(
  orgs: OrganizationRecord[],
  invoices: InvoiceRecord[],
  now: Date,
): DashboardFixture {
  // Ninguna prueba cambia de estado al caducar: las vencidas no cuentan como demos activas.
  const trials = orgs
    .filter((o) => o.status === "En prueba" && o.trialEndsOn && daysBetween(now, parse(o.trialEndsOn)) >= 0)
    .sort((a, b) => a.trialEndsOn!.localeCompare(b.trialEndsOn!));
  const week = trials.filter((o) => daysBetween(now, parse(o.trialEndsOn!)) <= 7).length;
  const failed = invoices.filter((i) => i.status === "Fallida" || i.status === "Reintentando");
  return {
    dateLabel: dayHeading(now.toISOString(), now).replace(/^Hoy, (.)/, (_, c) => c.toUpperCase()),
    nearLimit: orgs.filter(
      (o) => isNearLimit(o.warehouses, o.maxWh) || isNearLimit(o.people, o.maxPeople),
    ).length,
    kpiNotes: {
      active: "",
      trials: week ? `${week} termina${week === 1 ? "" : "n"} esta semana` : "",
      failed: failed.length ? `${failed.filter((i) => !i.next).length} sin más reintentos` : "",
      nearLimit: "Usan el 90 % o más de sus almacenes o personas",
    },
    trials: trials.slice(0, 5).map((o) => ({ orgId: o.id, ends: dayLabel(o.trialEndsOn!) })),
    attention: attention(orgs, invoices, now),
  };
}

/* Lo que pide atención en Inicio, de las listas ya cargadas. */
export function attention(
  orgs: OrganizationRecord[],
  invoices: InvoiceRecord[],
  now: Date,
): DashboardFixture["attention"] {
  const items: DashboardFixture["attention"] = [];
  for (const i of invoices.filter((i) => i.status === "Fallida" || i.status === "Reintentando")) {
    items.push({
      icon: "alert",
      tone: "danger",
      title: `Cobro fallido de ${i.org}`,
      detail: `${i.reason || "Sin motivo indicado"}. ${i.attempts === 1 ? "Va 1 intento" : `Van ${i.attempts} intentos`}.`,
      cta: "Ver cobro",
      to: "/billing",
    });
  }
  for (const o of orgs.filter((o) => o.status === "Suspendida")) {
    items.push({
      icon: "ban",
      tone: "danger",
      title: `${o.name} está suspendida`,
      detail: `Código ${o.code}.`,
      cta: "Ver organización",
      to: `/organizations/${o.id}`,
    });
  }
  for (const o of orgs) {
    if (o.status !== "En prueba" || !o.trialEndsOn) continue;
    const left = daysBetween(now, parse(o.trialEndsOn));
    if (left < 0 || left > 7) continue;
    items.push({
      icon: "calendar-clock",
      tone: "warning",
      title: `La prueba de ${o.name} termina el ${dayLabel(o.trialEndsOn)}`,
      detail: `Quedan ${left} ${left === 1 ? "día" : "días"}. ${o.ownerId ? `Lleva la cuenta ${o.owner}.` : "Todavía no tiene gestor de cuenta."}`,
      cta: "Ver organización",
      to: `/organizations/${o.id}`,
    });
  }
  return items;
}
