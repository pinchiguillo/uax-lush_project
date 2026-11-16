import { useSyncExternalStore } from "react";

import type { AuthState } from "../types";
import { initialAuthState } from "./fixtures/auth";
const SESSION_STORAGE_KEY = "estiba-auth-v2";

let sessionSnapshot: AuthState = initialAuthState();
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
  /* Unreadable session storage falls back to default session. */
}

const sessionListeners = new Set<() => void>();

function publishSession(next: AuthState) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(SESSION_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    /* Ignore storage quota errors for auth session. */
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
  async logout() {
    await Promise.resolve();
    publishSession({
      ...sessionSnapshot,
      authenticated: false,
    });
  },
};

export function useSession() {
  return useSyncExternalStore(
    sessionConsumer.subscribe,
    sessionConsumer.getSnapshot,
    sessionConsumer.getSnapshot,
  );
}
