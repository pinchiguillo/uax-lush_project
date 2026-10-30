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
