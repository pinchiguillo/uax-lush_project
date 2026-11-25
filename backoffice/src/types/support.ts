import type { EsIconName } from "../components/icons";
import type { ActivityPart, OrganizationActivity } from "./index";

export interface SupportSession {
  orgId: string;
  person: string;
  minutes: number;
  startedAt: string;
}

export interface SupportClientOrg {
  orgId: string;
  role: string;
}

export interface SupportWarehouse {
  code: string;
  tone: 1 | 2 | 3 | 4;
  name: string;
  city: string;
  role: string;
  occupancy: number;
}

export interface SupportCounts {
  lotes: number;
  recepciones: number;
  retraso: number;
  traspasos: number;
  recuentos: number;
}

export interface SupportKpi {
  key?: "occupancy" | "late";
  label: string;
  value: string;
  unit?: string;
  meta: string;
  icon: EsIconName;
  tone?: "warning" | "danger";
}

export interface SupportAttention {
  late?: boolean;
  tone: "danger" | "warning" | "transit";
  title: ActivityPart[];
  route?: [ActivityPart, ActivityPart];
  text: string;
  action: string;
  readOnly?: boolean;
}

export interface SupportActivity extends OrganizationActivity {
  asSession?: boolean;
}

export interface SupportClientView {
  orgs: SupportClientOrg[];
  warehouseRoles: Record<string, string>;
  counts: SupportCounts;
  panel: {
    date: string;
    updated: string;
    unread: number;
    occupancyAlert: number;
  };
  kpis: SupportKpi[];
  attention: SupportAttention[];
  activity: SupportActivity[];
}

export interface SupportDuration {
  minutes: number;
  label: string;
}

export interface SupportSetup {
  reason: string;
  minutes: number;
  durations: SupportDuration[];
}

export interface SupportFixture {
  session: SupportSession;
  client: SupportClientView;
  setup: Record<string, SupportSetup>;
  setupDefault: SupportSetup;
}
