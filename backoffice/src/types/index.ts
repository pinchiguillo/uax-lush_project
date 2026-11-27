export type OrganizationStatus =
  | "Activa"
  | "En prueba"
  | "Cobro fallido"
  | "Suspendida"
  | "Baja";

export type PlanName = "Básico" | "Profesional" | "Empresa";

export interface BillingDetails {
  legalName: string;
  cif: string;
  address: string;
  postalCode: string;
  city: string;
  province: string;
  email: string;
  paymentMethod: string;
}

export type BillingField = keyof BillingDetails;

export interface OrganizationRecord {
  /* UUID v4: identifica, relaciona y enruta. */
  id: string;
  /* Código visible («ORG-0412»): solo se muestra, se busca y se exporta. */
  code: string;
  name: string;
  cif: string;
  plan: PlanName;
  planNote: string;
  status: OrganizationStatus;
  warehouses: number;
  maxWh: number;
  people: number;
  maxPeople: number;
  joined: string;
  last: string;
  owner: string;
  province: string;
  billingDetails: BillingDetails;
  transfer?: PendingTransfer;
  /* De la API (#86): uuid del gestor, versión de los datos de facturación y fin de la prueba (ISO). */
  ownerId?: string;
  version?: number;
  trialEndsOn?: string | null;
}

export interface PendingTransfer {
  to: string;
  requestedBy: string;
  reason: string;
  requestedOn: string;
  deadline: string;
}

export interface OrganizationNote {
  author: string;
  date: string;
  text: string;
  pinned?: boolean;
}

export interface OrganizationWarehouse {
  code: string;
  tone: 1 | 2 | 3 | 4;
  name: string;
  city: string;
  locations: number;
  occupancy: number;
  people: number;
  last: string;
}

export type ActivityPart =
  | string
  | { code: string }
  | { warehouse: string; tone: 1 | 2 | 3 | 4 };

export interface OrganizationActivity {
  who: string;
  staffIcon?: "eye" | "shield";
  text: ActivityPart[];
  meta: string;
}

export interface OrganizationProfile {
  sector: string;
  contact: { name: string; role: string; email: string };
  supportPeople: string[];
  articles: number;
  maxArticles: number;
  billing: {
    status: string;
    nextInvoice: string;
  };
  warehouses: OrganizationWarehouse[];
  activity: OrganizationActivity[];
}

export interface InvoiceRecord {
  /* De la API (#86): uuid y fecha ISO del siguiente intento, que ordena mejor que la etiqueta. */
  id?: string;
  nextOn?: string | null;
  code: string;
  date: string;
  org: string;
  orgId: string;
  orgNote: string;
  amount: number;
  reason: string;
  note: string;
  attempts: number;
  next: string;
  status: "Fallida" | "Reintentando" | "Pendiente" | "Pagada";
}

export interface AuditEvent {
  name: string;
  action: string;
  org: string;
  orgId: string;
  type: "Soporte" | "Seguridad" | "Cobros" | "Plan" | "Cuenta";
  day: string;
  time: string;
  age: number;
  mode: "" | "Solo lectura" | "Con cambios";
  extra: string;
  ticket: string;
  reason: string;
}

export interface TeamAction {
  name: string;
  action: string;
  meta: string;
  auditQuery: string;
}

export interface PersonOrganization {
  name: string;
  orgId: string;
  role: string;
  warehouses: { code: string; tone: 1 | 2 | 3 | 4; role: string }[];
  note: string;
}

export interface PersonAlert {
  tone: "" | "success" | "warning" | "danger";
  title: string;
  text: string;
}

export type PersonActionKind =
  | "reset-mfa"
  | "close-sessions"
  | "password-link"
  | "resend-invite"
  | "block"
  | "unblock";

export interface DirectoryPerson {
  id: string;
  name: string;
  email: string;
  status: "Activa" | "Invitación pendiente" | "Bloqueada";
  last: string;
  joined: string;
  mfa: string;
  sessions: string;
  openSessions: number;
  orgs: PersonOrganization[];
  alert?: PersonAlert;
  action: {
    label: string;
    primary?: boolean;
    kind: "reset-mfa" | "password-link" | "resend-invite" | "unblock";
  };
  resetReason?: string;
}

export interface PersonChange {
  status: DirectoryPerson["status"];
  mfa: string;
  sessions: string;
  openSessions: number;
  alert: PersonAlert;
  action: DirectoryPerson["action"];
}

export interface PersonEntry {
  personId: string;
  event: AuditEvent;
  teamAction?: TeamAction;
}

export type PersonField = "reason" | "email";

export interface StaffUser {
  name: string;
  email: string;
  role: string;
  /* De la API (#86): «staff:admin», «staff:support», «staff:billing». */
  roles?: string[];
  id?: string;
}

export interface DashboardFixture {
  dateLabel: string;
  updatedLabel: string;
  nearLimit: number;
  kpiNotes: Record<"active" | "trials" | "failed" | "nearLimit", string>;
  trials: { orgId: string; ends: string; steps: number }[];
  attention: {
    icon: "alert" | "ban" | "calendar-clock" | "people" | "eye";
    tone: "danger" | "warning" | "primary" | "staff";
    title: string;
    detail: string;
    cta: string;
    to: string;
  }[];
}

export type ThemePreference = "light" | "dark" | "system";

export interface SearchPreferences {
  organizations: boolean;
  people: boolean;
  invoices: boolean;
}

export interface Preferences {
  theme: ThemePreference;
  search: SearchPreferences;
}

export interface PlanOption {
  name: PlanName;
  warehouses: number;
  people: number;
  price: number;
}

export interface OrganizationCatalog {
  plans: PlanOption[];
  provinces: string[];
  trialEnds: string;
}

export type NewOrganizationStart = "En prueba" | "Activa";

export interface NewOrganizationInput {
  name: string;
  cif: string;
  province: string;
  plan: PlanName;
  start: NewOrganizationStart;
  owner: string;
  adminName: string;
  adminEmail: string;
}

export type NewOrganizationField =
  | "name"
  | "cif"
  | "province"
  | "plan"
  | "start"
  | "owner"
  | "adminName"
  | "adminEmail";

export interface CreatedOrganization {
  organization: OrganizationRecord;
  admin: { name: string; email: string };
  event: AuditEvent;
  teamAction: TeamAction;
}

export interface OrganizationChange {
  plan?: PlanName;
  maxWh?: number;
  maxPeople?: number;
  transfer?: PendingTransfer;
  status?: "Suspendida";
  billingDetails?: BillingDetails;
}

export interface AccountManager {
  name: string;
  email: string;
  id?: string;
}

export interface ChangeEntry {
  orgId: string;
  event: AuditEvent;
  teamAction: TeamAction;
}

export type ChangeField = "plan" | "owner" | "reason";
