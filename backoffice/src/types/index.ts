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
  /* uuid del gestor, versión de los datos de facturación (para el 409) y fin de la prueba (ISO). */
  ownerId: string;
  version: number;
  trialEndsOn: string | null;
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
}

export interface OrganizationWarehouse {
  code: string;
  tone: 1 | 2 | 3 | 4;
  name: string;
  city: string;
  locations: number;
  occupancy: number;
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
  contact?: { name: string; role: string; email: string };
  supportPeople: { id: string; label: string }[];
  warehouses: OrganizationWarehouse[];
  activity: OrganizationActivity[];
}

export interface InvoiceRecord {
  id: string;
  /* Fecha ISO del siguiente intento: ordena mejor que la etiqueta. */
  nextOn: string | null;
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
  orgs: PersonOrganization[];
  alert?: PersonAlert;
  action: {
    label: string;
    primary?: boolean;
    kind: "reset-mfa" | "password-link" | "resend-invite" | "unblock";
  };
  resetReason?: string;
}

export type PersonField = "reason" | "email";

export interface StaffUser {
  name: string;
  email: string;
  role: string;
  /* «staff:admin», «staff:support», «staff:billing». */
  roles: string[];
  id: string;
}

export interface DashboardFixture {
  dateLabel: string;
  nearLimit: number;
  kpiNotes: Record<"active" | "trials" | "failed" | "nearLimit", string>;
  trials: { orgId: string; ends: string }[];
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
  /* uuid del gestor. */
  owner: string;
  adminEmail: string;
}

export type NewOrganizationField =
  | "name"
  | "cif"
  | "province"
  | "plan"
  | "start"
  | "owner"
  | "adminEmail";

export interface AccountManager {
  id: string;
  name: string;
  email: string;
}

export type ChangeField = "plan" | "owner" | "reason";
