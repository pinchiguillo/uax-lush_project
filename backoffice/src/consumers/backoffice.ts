import { useMemo, useSyncExternalStore } from "react";
import { initialState } from "../data/state";
import type { StaffRole } from "../types";

export { statusTone } from "../data";

export const normalizeSearch = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

const STORAGE_KEY = "estiba-backoffice-v2";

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
        invoices: (parsed.invoices ?? snapshot.invoices).map((invoice: import("../types").InvoiceRecord) => ({
          ...invoice,
          status: invoice.status ?? (invoice.next ? "Reintentando" : "Fallida"),
        })),
        platformSettings: { ...snapshot.platformSettings, ...parsed.platformSettings },
        orgNotesById: Object.fromEntries(Object.entries(parsed.orgNotesById ?? snapshot.orgNotesById).map(([id, notes]) => [id,
          (notes as (string | import("../types").OrganizationNote)[]).map((note) => typeof note === "string" ? { text: note, author: "", pinned: false } : note),
        ])),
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

  async logout() { await this.mutate((draft) => { draft.authenticated = false; }); },
  async login() { await this.mutate((draft) => { draft.authenticated = true; }); },
  async addOrganizationNote(orgId: string, note: string) {
    const clean = note.trim();
    if (!clean) throw Error("Escribe el contenido de la nota.");
    await this.mutate((d) => {
      const current = d.orgNotesById[orgId] || [];
      d.orgNotesById[orgId] = [...current, { text: clean, author: d.session.user.name, pinned: false }];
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


export function selectDashboardMetrics(state: BackofficeState): import("../types").Metric[] {
  return [
    { label: "Organizaciones activas", value: String(state.organizations.filter((org) => org.status === "Activa").length), note: "En el directorio disponible" },
    { label: "En prueba", value: String(state.organizations.filter((org) => org.status === "En prueba").length), note: "En el directorio disponible" },
    { label: "Cobros fallidos", value: String(state.invoices.filter((invoice) => invoice.status === "Fallida" || invoice.status === "Reintentando").length), note: "En el registro disponible", warning: true },
    { label: "Cerca del límite del plan", value: String(state.organizations.filter((org) => org.warehouses / org.maxWh >= state.platformSettings.nearLimitRatio || org.people / org.maxPeople >= state.platformSettings.nearLimitRatio).length), note: `Usan el ${state.platformSettings.nearLimitRatio * 100} % o más de sus almacenes o personas` },
  ];
}

export function selectBillingMetrics(state: BackofficeState): import("../types").Metric[] {
  const failed = state.invoices.filter((invoice) => invoice.status === "Fallida" || invoice.status === "Reintentando");
  return [
    { label: "Cobros fallidos", value: String(failed.length), note: `${failed.filter((invoice) => invoice.next).length} con reintento programado`, warning: true },
    { label: "Pendiente de cobro", value: failed.reduce((sum, invoice) => sum + invoice.amount, 0).toLocaleString("es-ES", { style: "currency", currency: "EUR" }), note: `En ${failed.length} facturas, IVA incluido` },
    { label: "Recuperado en reintentos", value: state.invoices.filter((invoice) => invoice.status === "Pagada" && invoice.attempts > 1).reduce((sum, invoice) => sum + invoice.amount, 0).toLocaleString("es-ES", { style: "currency", currency: "EUR" }), note: `${state.invoices.filter((invoice) => invoice.status === "Pagada" && invoice.attempts > 1).length} cobros recuperados` },
  ];
}

export function selectTeamMetrics(state: BackofficeState): import("../types").Metric[] {
  return [
    { label: "Personas en el equipo", value: String(state.staffMembers.length), note: `${state.staffMembers.filter((member) => member.mfaEnabled).length} con verificación en dos pasos activa` },
    { label: "Con soporte avanzado", value: String(state.staffMembers.filter((member) => state.advancedSupportRoles.includes(member.role)).length), note: "Pueden autorizar sesiones con edición" },
    { label: "Sesiones de soporte activas", value: String(state.staffMembers.filter((member) => member.supportSessionId).length), note: state.staffMembers.filter((member) => member.supportSessionId).map((member) => `${member.name}: ${member.activeSession}`).join(" · "), warning: true },
    { label: "Llave física FIDO2 / WebAuthn", value: `${state.staffMembers.filter((member) => member.hardwareKey).length} de ${state.staffMembers.length}`, note: state.platformSettings.hardwareKeyPolicy },
  ];
}
