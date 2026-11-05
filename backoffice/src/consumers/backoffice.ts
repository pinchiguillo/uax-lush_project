import { useMemo, useSyncExternalStore } from "react";
import * as seed from "../data";
import type { StaffRole } from "../types";

export { statusTone } from "../data";

export const normalizeSearch = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const STORAGE_KEY = "estiba-backoffice-v2";

const initialState = () => ({
  organizations: seed.organizations.map((o) => ({ ...o })),
  invoices: seed.invoices.map((i) => ({ ...i })),
  events: seed.events.map((e) => ({ ...e })),
  people: seed.people.map((p) => ({ ...p })),
  staffMembers: seed.staffMembers.map((s) => ({
    ...s,
    capabilities: [...s.capabilities],
  })),
  platformPlans: seed.platformPlans.map((p) => ({ ...p })),
  orgNotesById: {
    "ORG-0412": [
      "Lucía prefiere que la avisemos por correo antes de entrar en su cuenta, salvo urgencias.",
      "Preguntan por la integración con su ERP. Aún no hay fecha: no prometer nada.",
    ],
  } as Record<string, string[]>,
  orgWarehousesById: {
    "ORG-0412": [
      { code: "MAD-01", name: "Coslada", locs: "4.200", occ: 86, people: 8 },
      {
        code: "BCN-02",
        name: "Zona Franca",
        locs: "3.600",
        occ: 71,
        people: 6,
      },
      { code: "VLC-03", name: "Riba-roja", locs: "2.400", occ: 64, people: 4 },
      {
        code: "SVQ-04",
        name: "Dos Hermanas",
        locs: "1.800",
        occ: 96,
        people: 3,
      },
    ],
  } as Record<
    string,
    { code: string; name: string; locs: string; occ: number; people: number }[]
  >,
  platformSettings: {
    defaultSupportDuration: "30",
    requireTicket: true,
    requireDualAuth: true,
    maxInvoiceAttempts: 4,
    retryDays: "7, 14, 21",
    invoiceSeries: "FAC-2026-",
    defaultVat: "21 %",
  },
  dashboardTrials: [
    { name: "Mercado Hostelero del Sur", plan: "Profesional", ends: "30 oct", steps: 4 },
    { name: "Conservas Arnela", plan: "Profesional", ends: "3 nov", steps: 2 },
    { name: "Logística Duero", plan: "Profesional", ends: "5 nov", steps: 3 },
    { name: "Talleres Iruña", plan: "Profesional", ends: "6 nov", steps: 1 },
    { name: "Hortícola del Segura", plan: "Profesional", ends: "9 nov", steps: 0 },
  ],
  dashboardAttention: [
    {
      tone: "danger" as const,
      title: "Cobro fallido de Transportes Ferrán",
      detail:
        "La tarjeta ha caducado y van 2 intentos de 4. El siguiente es el miércoles 28 oct.",
      cta: "Ver cobro",
      to: "/billing",
    },
    {
      tone: "danger" as const,
      title: "Frío Levante lleva 3 días suspendida",
      detail:
        "No ha pagado la factura de septiembre tras 4 intentos. Si no se resuelve, pasa a baja el 22 nov.",
      cta: "Ver cobro",
      to: "/billing",
    },
    {
      tone: "warning" as const,
      title: "La prueba de Mercado Hostelero del Sur termina el viernes",
      detail:
        "Usan 3 de 3 almacenes y ya han importado 1.840 artículos. Lleva la cuenta Óscar Pita.",
      cta: "Ver organización",
      to: "/organizations/ORG-0518",
    },
    {
      tone: "warning" as const,
      title: "Agroval Cooperativa pide más personas",
      detail:
        "Tienen 9 de 10 en el plan Profesional. Lo pidió Jorgina Sala, su administradora, el viernes por correo.",
      cta: "Ver organización",
      to: "/organizations/ORG-0398",
    },
    {
      tone: "warning" as const,
      title: "Tienes una sesión de soporte abierta en Norvia Distribución",
      detail: "En solo lectura, como Lucía Martín. Quedan 18 min.",
      cta: "Ver vista previa de soporte",
      to: "/support-preview",
    },
  ],
  loading: false,
  error: null as string | null,
  updatedAt: new Date().toISOString(),
});

export type BackofficeState = ReturnType<typeof initialState>;

let snapshot: BackofficeState = initialState();
try {
  const saved =
    typeof localStorage !== "undefined" && localStorage.getItem(STORAGE_KEY);
  if (saved) {
    const parsed = JSON.parse(saved);
    if (parsed && typeof parsed === "object" && Array.isArray(parsed.organizations)) {
      snapshot = {
        ...snapshot,
        ...parsed,
      };
    }
  }
} catch {
  /* Unreadable cache falls back to initial seed. */
}

const listeners = new Set<() => void>();

export const backofficeConsumer = {
  getSnapshot: () => snapshot,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  async mutate(change: (draft: BackofficeState) => void) {
    await Promise.resolve();
    const draft = structuredClone(snapshot);
    change(draft);
    draft.updatedAt = new Date().toISOString();
    if (typeof localStorage !== "undefined") {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(draft));
    }
    snapshot = draft;
    listeners.forEach((l) => l());
  },

  async addOrganizationNote(orgId: string, note: string) {
    const clean = note.trim();
    if (!clean) throw Error("Escribe el contenido de la nota.");
    await this.mutate((d) => {
      const current = d.orgNotesById[orgId] || [];
      d.orgNotesById[orgId] = [...current, clean];
    });
  },

  async retryInvoice(code: string) {
    await this.mutate((d) => {
      const inv = d.invoices.find((i) => i.code === code);
      if (!inv || !inv.next)
        throw Error("Esta factura no admite más reintentos automáticos.");
    });
    throw Error(
      `No se ha realizado ningún cobro. El reintento de ${code} necesita la integración de pagos del backend.`,
    );
  },

  async resetPersonMfa(personId: string, reason: string) {
    if (!reason.trim()) throw Error("Debes indicar un motivo auditado.");
    await Promise.resolve(personId);
    throw Error(
      "No se ha restablecido la verificación. Esta acción requiere autorización y auditoría en el backend.",
    );
  },

  async inviteStaffMember(input: {
    name: string;
    email: string;
    role: StaffRole;
  }) {
    await Promise.resolve(input);
    throw Error(
      "El alta de personal interno requiere aprovisionamiento en el proveedor SSO corporativo y validación del backend.",
    );
  },

  async updatePlatformSettings(
    partial: Partial<BackofficeState["platformSettings"]>,
  ) {
    await this.mutate((d) => {
      d.platformSettings = {
        ...d.platformSettings,
        ...partial,
      };
    });
  },
};

export function useBackoffice() {
  return useSyncExternalStore(
    backofficeConsumer.subscribe,
    backofficeConsumer.getSnapshot,
    backofficeConsumer.getSnapshot,
  );
}

export function useBackofficeSelector<T>(
  selector: (state: BackofficeState) => T,
): T {
  const state = useBackoffice();
  return useMemo(() => selector(state), [state, selector]);
}
