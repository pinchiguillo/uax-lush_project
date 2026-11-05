import { useSyncExternalStore } from "react";
import type { ShellOrganization, ShellUser } from "@estiba/ui";

export interface AuthState {
  authenticated: boolean;
  user: ShellUser & { firstName: string };
  activeOrgId: string;
  organizations: ShellOrganization[];
}

const AUTH_STORAGE_KEY = "estiba-auth-v2";

const initialAuthState = (): AuthState => ({
  authenticated: true,
  user: {
    firstName: "Lucía",
    name: "Lucía Martín",
    email: "lucia.martin@example.com",
    role: "Responsable de almacén",
    shortRole: "Almacén",
  },
  activeOrgId: "norvia",
  organizations: [
    {
      id: "norvia",
      initials: "ND",
      name: "Norvia Distribución",
      role: "Administradora, 4 almacenes",
      warehouses: ["MAD-01", "BCN-02", "VLC-03", "SVQ-04"],
      available: true,
    },
    {
      id: "agroval",
      initials: "AC",
      name: "Agroval Cooperativa",
      role: "Responsable de almacén, 2 almacenes",
      warehouses: ["LOG-01", "HSC-02"],
      available: false,
    },
    {
      id: "ferran",
      initials: "TF",
      name: "Transportes Ferrán",
      role: "Solo consulta, 1 almacén",
      warehouses: ["ZAZ-01"],
      available: false,
    },
  ],
});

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
