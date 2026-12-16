import { useSyncExternalStore } from "react";

import type { SessionState } from "../types";
import { toSessionState, type MeRaw } from "./adapters";
import { brand } from "./config";
import { api, setActiveOrg } from "./http";
import * as session from "./session";

const ACTIVE_ORG_KEY = "estiba-active-org";
// Clave de la sesión simulada anterior: solo se borra al salir.
const LEGACY_SESSION_KEY = "estiba-session-v1";

// Sin sesión hasta que la API entregue la persona y sus organizaciones.
let sessionSnapshot: SessionState = {
  organizationPermissions: {},
  brand,
  user: { firstName: "", lastName: "", name: "", email: "", role: "", shortRole: "" },
  activeOrgId: "",
  organizations: [],
  invitations: [],
  loaded: false,
};
// Sube con cada cambio de organización: lo que se pidió antes de un cambio no debe publicarse después.
let epoch = 0;
// «Último acceso» solo lo escribe /enter: la organización restaurada al arrancar también cuenta como entrada.
let entered = false;

const sessionListeners = new Set<() => void>();

function storage(action: (s: Storage) => void) {
  try {
    if (typeof localStorage !== "undefined") action(localStorage);
  } catch {
    /* Sin almacenamiento solo se pierde la elección recordada. */
  }
}

function publishSession(next: SessionState) {
  if (next.activeOrgId !== sessionSnapshot.activeOrgId) epoch++;
  setActiveOrg(next.activeOrgId);
  sessionSnapshot = next;
  sessionListeners.forEach((listener) => listener());
}

export const sessionConsumer = {
  getSnapshot: () => sessionSnapshot,
  get epoch() {
    return epoch;
  },
  subscribe: (listener: () => void) => {
    sessionListeners.add(listener);
    return () => {
      sessionListeners.delete(listener);
    };
  },
  async load() {
    const started = epoch;
    const me = await api.request<MeRaw>("GET", "/api/me");
    if (started !== epoch) return;
    let stored: string | null = null;
    storage((s) => (stored = s.getItem(ACTIVE_ORG_KEY)));
    publishSession(toSessionState(me, stored));
    if (!entered && sessionSnapshot.activeOrgId) {
      entered = true;
      try {
        await api.request("POST", `/api/organizations/${sessionSnapshot.activeOrgId}/enter`);
      } catch {
        /* Sin él la app funciona igual: un fallo aquí no debe impedir el arranque. */
      }
    }
  },
  async selectOrganization(orgId: string) {
    const org = sessionSnapshot.organizations.find((o) => o.id === orgId);
    if (!org) throw Error("Organización no encontrada.");
    entered = true;
    await api.request("POST", `/api/organizations/${orgId}/enter`);
    storage((s) => s.setItem(ACTIVE_ORG_KEY, orgId));
    // Recargar /me reconstruye marca y rol con la membresía nueva; el epoch solo sube si cambia la organización.
    await this.load();
    return org;
  },
  async createOrganization(name: string) {
    const org = await api.request<{ uuid: string }>("POST", "/api/organizations", { name });
    // selectOrganization ya entra en la nueva: que este load no lo haga también.
    entered = true;
    await this.load();
    return this.selectOrganization(org.uuid);
  },
  async acceptInvitation(id: string) {
    await api.request("POST", `/api/my-invitations/${id}/accept`);
    await this.load();
  },
  async rejectInvitation(id: string) {
    await api.request("POST", `/api/my-invitations/${id}/reject`);
    await this.load();
  },
  async uploadLogo(file: Blob) {
    await api.upload(`/api/organizations/${sessionSnapshot.activeOrgId}/logo`, file);
    await this.load();
  },
  async removeLogo() {
    await api.request("DELETE", `/api/organizations/${sessionSnapshot.activeOrgId}/logo`);
    await this.load();
  },
  logout() {
    storage((s) => {
      s.removeItem(ACTIVE_ORG_KEY);
      s.removeItem(LEGACY_SESSION_KEY);
    });
    session.logout();
  },
};

export function useSession() {
  return useSyncExternalStore(
    sessionConsumer.subscribe,
    sessionConsumer.getSnapshot,
    sessionConsumer.getSnapshot,
  );
}
