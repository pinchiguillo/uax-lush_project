import { useSyncExternalStore } from "react";

import type { SessionState } from "../types";
import { brand } from "./config";
const SESSION_STORAGE_KEY = "estiba-session-v1";
// El login vive en auth/: al cerrar sesión se vuelve allí.
export const AUTH_URL = import.meta.env.VITE_AUTH_URL || "http://localhost:5192/login";

// Sin sesión hasta que la API entregue la persona y sus organizaciones.
let sessionSnapshot: SessionState = {
  organizationPermissions: {},
  brand,
  user: { firstName: "", lastName: "", name: "", email: "", role: "", shortRole: "" },
  activeOrgId: "",
  organizations: [],
};
try {
  const saved =
    typeof localStorage !== "undefined" &&
    localStorage.getItem(SESSION_STORAGE_KEY);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (parsed && typeof parsed === "object" && parsed.user) {
      sessionSnapshot = {
        ...sessionSnapshot,
        ...parsed,
        user: { ...parsed.user, firstName: parsed.user.firstName ?? parsed.user.name?.split(" ")[0] ?? "", lastName: parsed.user.lastName ?? parsed.user.name?.split(" ").slice(1).join(" ") ?? "" },
      };
    }
  }
} catch {
  /* Si el almacenamiento no se puede leer, se usa la sesión por defecto. */
}

const sessionListeners = new Set<() => void>();

function publishSession(next: SessionState) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    /* Ignora errores de cuota del almacenamiento de la sesión. */
  }
  sessionSnapshot = next;
  sessionListeners.forEach((listener) => listener());
}

export const sessionConsumer = {
  getSnapshot: () => sessionSnapshot,
  subscribe: (listener: () => void) => {
    sessionListeners.add(listener);
    return () => {
      sessionListeners.delete(listener);
    };
  },
  async selectOrganization(orgId: string) {
    await Promise.resolve();
    const org = sessionSnapshot.organizations.find((o) => o.id === orgId);
    if (!org) throw Error("Organización no encontrada.");
    publishSession({
      ...sessionSnapshot,
      activeOrgId: org.id,
    });
    return org;
  },
  logout() {
    try {
      localStorage.removeItem(SESSION_STORAGE_KEY);
    } catch {
      /* Sin almacenamiento no hay sesión que borrar. */
    }
    window.location.assign(AUTH_URL);
  },
};

export function useSession() {
  return useSyncExternalStore(
    sessionConsumer.subscribe,
    sessionConsumer.getSnapshot,
    sessionConsumer.getSnapshot,
  );
}
