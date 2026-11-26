import { useSyncExternalStore } from "react";
import type { AuthState } from "../types";
import { initialAuthState } from "./fixtures/auth";

const AUTH_STORAGE_KEY = "estiba-auth-v2";

let authSnapshot: AuthState = initialAuthState();
try {
  const saved =
    typeof localStorage !== "undefined" &&
    localStorage.getItem(AUTH_STORAGE_KEY);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (parsed && typeof parsed === "object" && parsed.user) {
      authSnapshot = {
        ...authSnapshot,
        ...parsed,
        user: {
          ...parsed.user,
          firstName: parsed.user.firstName ?? parsed.user.name?.split(" ")[0] ?? "",
          lastName: parsed.user.lastName ?? parsed.user.name?.split(" ").slice(1).join(" ") ?? "",
        },
      };
    }
  }
} catch {
  /* Unreadable session storage falls back to default session. */
}

const authListeners = new Set<() => void>();

function publishAuth(next: AuthState) {
  try {
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(AUTH_STORAGE_KEY, JSON.stringify(next));
    }
  } catch {
    /* Ignore storage quota errors for auth session. */
  }
  authSnapshot = next;
  authListeners.forEach((listener) => listener());
}

export const authConsumer = {
  getSnapshot: () => authSnapshot,
  subscribe: (listener: () => void) => {
    authListeners.add(listener);
    return () => {
      authListeners.delete(listener);
    };
  },
  async selectOrganization(orgId: string) {
    await Promise.resolve();
    const org = authSnapshot.organizations.find((o) => o.id === orgId);
    if (!org) throw Error("Organización no encontrada.");
    publishAuth({
      ...authSnapshot,
      activeOrgId: org.id,
    });
    return org;
  },
  async login(email?: string) {
    await Promise.resolve();
    publishAuth({
      ...authSnapshot,
      authenticated: true,
      user: email
        ? {
            ...authSnapshot.user,
            email,
          }
        : authSnapshot.user,
    });
  },
  async logout() {
    await Promise.resolve();
    publishAuth({
      ...authSnapshot,
      authenticated: false,
    });
  },
};

export function useAuth() {
  return useSyncExternalStore(
    authConsumer.subscribe,
    authConsumer.getSnapshot,
    authConsumer.getSnapshot,
  );
}
