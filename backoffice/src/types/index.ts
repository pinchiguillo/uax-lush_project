export type BadgeTone = "neutral" | "success" | "warning" | "danger" | "primary";

export interface OrganizationRecord {
  id: string;
  name: string;
  cif: string;
  plan: "Básico" | "Profesional" | "Empresa";
  status: "Activa" | "En prueba" | "Cobro fallido" | "Suspendida" | "Baja";
  warehouses: number;
  maxWh: number;
  people: number;
  maxPeople: number;
  joined: string;
  last: string;
  owner: string;
  province: string;
}

export interface InvoiceRecord {
  code: string;
  date: string;
  org: string;
  orgId: string;
  amount: number;
  reason: string;
  attempts: number;
  next: string;
  status?: "Fallida" | "Reintentando" | "Pendiente" | "Pagada";
}

export interface AuditEvent {
  name: string;
  action: string;
  org: string;
  type: "Soporte" | "Seguridad" | "Cobros" | "Plan";
  time: string;
  age: number;
  mode: string;
  ticket: string;
  reason: string;
}

export interface DirectoryPerson {
  id: string;
  name: string;
  email: string;
  org: string;
  role: string;
  status: "Activa" | "Invitación pendiente" | "Bloqueada";
  mfa: boolean;
}

export type StaffRole =
  | "Soporte"
  | "Soporte avanzado"
  | "Gestión de cuentas"
  | "Administración";

export interface StaffMember {
  id: string;
  name: string;
  email: string;
  role: StaffRole;
  department: string;
  accountsManaged: number;
  mfaEnabled: boolean;
  hardwareKey: boolean;
  activeSession: string;
  supportSessionId?: string;
  lastActive: string;
  status: "Activo" | "De guardia" | "Ausente";
  capabilities: string[];
}

export interface PlatformPlanConfig {
  name: "Básico" | "Profesional" | "Empresa";
  monthlyEur: number;
  maxWarehouses: number;
  maxPeople: number;
  trialDays: number;
  supportSla: string;
  activeOrgs: number;
}


export interface OrganizationNote { text: string; author: string; pinned: boolean }
export interface OrganizationProfile { legalName: string; address: string; contact: { name: string; email: string } }
export interface PersonAccess { alert?: string; sessions: string[] }
export interface Metric { label: string; value: string; note: string; warning?: boolean }
export interface SupportSession {
  organizationId: string; organizationName: string; person: string; staffName: string;
  remainingMinutes: number; mode: string; warehouseCount: number;
  metrics: Metric[];
  alerts: { title: string; detail: string; tone: "danger" | "warning" }[];
}
export interface ServiceStatus { name: string; description: string; status: string; tone: BadgeTone }
export interface BackofficeContext {
  brand: import("@estiba/ui").BrandConfig;
  session: { user: import("@estiba/ui").ShellUser; organizations: import("@estiba/ui").ShellOrganization[]; organizationName: string; warehouseCodes: string[] };
  organizationProfiles: Record<string, OrganizationProfile>;
  personAccess: Record<string, PersonAccess>;
  supportPeopleByOrg: Record<string, { id: string; name: string; role: string }[]>;
  supportSessions: SupportSession[];
  onboardingSteps: string[];
  staffRoles: StaffRole[];
  advancedSupportRoles: StaffRole[];
  services: ServiceStatus[];
  auditPeriods: { days: number; label: string }[];
}
