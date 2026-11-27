import type { OrganizationActivity } from "./index";

export interface SupportSession {
  id: string;
  orgId: string;
  /* uuid de la persona del cliente y su nombre, para mostrarlo. */
  personId: string;
  person: string;
  /* Minutos que dura la sesión (los que quedan los calcula la vista con endsAt). */
  minutes: number;
  startedAt: string;
  endsAt: string;
  active: boolean;
  reason: string;
}

export interface SupportWarehouse {
  code: string;
  tone: 1 | 2 | 3 | 4;
  name: string;
  city: string;
  role: string;
  occupancy: number;
  /* Umbral de aviso de ocupación, en %. */
  warningPct: number;
}

/* Lo que la API da de la vista del cliente: sin contadores, valor del inventario ni retrasos. */
export interface SupportClientView {
  role: string;
  warehouses: SupportWarehouse[];
  alerts: { open: number; critical: number };
  activity: OrganizationActivity[];
}

export interface SupportView {
  session: SupportSession;
  /* Null si la sesión ya terminó: la API no la sirve. */
  client: SupportClientView | null;
}

export interface SupportDuration {
  minutes: number;
  label: string;
}
