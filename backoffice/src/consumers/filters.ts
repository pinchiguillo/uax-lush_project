import { isFailing } from "./status";
import type {
  AuditEvent,
  DirectoryPerson,
  InvoiceRecord,
  OrganizationActivity,
  OrganizationRecord,
  SearchPreferences,
} from "../types";

export const normalizeSearch = (value: string) =>
  value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

export const sections: {
  key: string;
  label: string;
  sub?: string;
  to: string;
}[] = [
  { key: "home", label: "Inicio", to: "/" },
  { key: "organizations", label: "Organizaciones", to: "/organizations" },
  { key: "people", label: "Personas", to: "/people" },
  { key: "billing", label: "Facturas y cobros", to: "/billing" },
  { key: "audit", label: "Auditoría", to: "/audit" },
  { key: "team", label: "Equipo de Estiba", to: "/team" },
  { key: "settings", label: "Ajustes de la plataforma", to: "/settings" },
];

export function searchPlaceholder(scope: SearchPreferences) {
  const targets = [
    ...(scope.organizations ? ["organización"] : []),
    ...(scope.people ? ["persona"] : []),
    ...(scope.organizations ? ["CIF"] : []),
    ...(scope.invoices ? ["factura"] : []),
  ];
  return targets.length
    ? `Buscar ${new Intl.ListFormat("es", { type: "disjunction" }).format(targets)}`
    : "Buscar sección";
}

export function searchSummary(scope: SearchPreferences) {
  const targets = [
    "secciones",
    ...(scope.organizations ? ["organizaciones"] : []),
    ...(scope.people ? ["personas"] : []),
    ...(scope.invoices ? ["facturas"] : []),
  ];
  return targets.length > 1
    ? `Ctrl K busca ${new Intl.ListFormat("es", { type: "conjunction" }).format(targets)}.`
    : "Ctrl K solo busca secciones.";
}

export function globalSearch(
  query: string,
  {
    organizations,
    people,
    invoices,
  }: {
    organizations: OrganizationRecord[];
    people: DirectoryPerson[];
    invoices: InvoiceRecord[];
  },
  scope: SearchPreferences = {
    organizations: true,
    people: true,
    invoices: true,
  },
) {
  const needle = normalizeSearch(query.trim());
  if (!needle) return [];
  const hit = (text: string) => normalizeSearch(text).includes(needle);
  const startsWord = (text: string) =>
    ` ${normalizeSearch(text)}`.includes(` ${needle}`);
  const records = [
    ...(scope.organizations ? organizations : [])
      .filter((o) => hit(`${o.name} ${o.code} ${o.cif}`))
      .map((o) => ({
        key: o.id,
        label: o.name,
        sub: `Organización, CIF ${o.cif}`,
        to: `/organizations/${o.id}`,
      })),
    ...(scope.people ? people : [])
      .filter((p) => hit(`${p.name} ${p.email}`))
      .map((p) => ({
        key: p.id,
        label: p.name || p.email,
        sub:
          p.status === "Activa"
            ? `Persona, ${p.email}`
            : `Persona, ${p.email}, ${p.status.toLowerCase()}`,
        to: `/people?q=${encodeURIComponent(p.email)}`,
      })),
    ...(scope.invoices ? invoices : [])
      .filter((i) => hit(`${i.code} ${i.org}`))
      .map((i) => ({
        key: i.code,
        label: i.code,
        sub: `Factura de ${i.org}`,
        to: `/billing?organization=${i.orgId}&tab=all`,
      })),
  ];
  return [
    ...sections
      .filter((s) => startsWord(s.label))
      .map((s) => ({ ...s, sub: "Sección" })),
    ...records.filter((r) => startsWord(r.label)),
    ...records.filter((r) => !startsWord(r.label)),
  ].slice(0, 8);
}

export const isNearLimit = (n: number, max: number) =>
  max > 1 && n / max >= 0.9;

export function filterOrganizations(
  list: OrganizationRecord[],
  filters: {
    status?: string;
    plan?: string;
    owner?: string;
    province?: string;
    near?: boolean;
    query?: string;
  },
) {
  const { status, plan, owner, province, near, query = "" } = filters;
  const needle = normalizeSearch(query.trim());
  return list.filter(
    (o) =>
      (!status || o.status === status) &&
      (!plan || o.plan === plan) &&
      (!owner || o.owner === owner) &&
      (!province || o.province === province) &&
      (!near ||
        isNearLimit(o.warehouses, o.maxWh) ||
        isNearLimit(o.people, o.maxPeople)) &&
      (!needle ||
        normalizeSearch(`${o.name} ${o.cif} ${o.code}`).includes(needle)),
  );
}

export type BillingTab = "failed" | "pending" | "paid" | "all";

const months = [
  "ene",
  "feb",
  "mar",
  "abr",
  "may",
  "jun",
  "jul",
  "ago",
  "sep",
  "oct",
  "nov",
  "dic",
];

const dateKey = (value: string) => {
  const [day, month] = value.split(" ");
  return months.indexOf(month) * 100 + Number(day);
};

export function filterInvoices(
  list: InvoiceRecord[],
  tab: BillingTab,
  orgId: string,
  asc: boolean,
) {
  const scoped = list.filter(
    (i) =>
      (!orgId || i.orgId === orgId) &&
      (tab === "failed"
        ? isFailing(i)
        : tab === "pending"
          ? i.status === "Pendiente"
          : tab === "paid"
            ? i.status === "Pagada"
            : true),
  );
  if (tab !== "failed") return scoped;
  return [...scoped].sort((a, b) => {
    const ka = a.next ? dateKey(a.next) : Infinity;
    const kb = b.next ? dateKey(b.next) : Infinity;
    if (ka === kb) return 0;
    return (ka < kb ? -1 : 1) * (asc ? 1 : -1);
  });
}

export function filterPeople(list: DirectoryPerson[], query: string) {
  const needle = normalizeSearch(query.trim());
  return list.filter(
    (p) =>
      !needle ||
      normalizeSearch(p.name).includes(needle) ||
      normalizeSearch(p.email).includes(needle),
  );
}

export function filterAuditEvents(
  list: AuditEvent[],
  filters: { who?: string; org?: string; type?: string; query?: string },
) {
  const { who, org, type, query = "" } = filters;
  const needle = normalizeSearch(query.trim());
  return list.filter(
    (e) =>
      (!who || e.name === who) &&
      (!org || e.org === org) &&
      (!type || e.type === type) &&
      (!needle ||
        normalizeSearch(`${e.ticket} ${e.org} ${e.name} ${e.action}`).includes(needle)),
  );
}

export const organizationTrail = (
  entries: { event: AuditEvent }[],
  orgId: string,
): OrganizationActivity[] =>
  entries
    .filter(({ event }) => event.orgId === orgId)
    .map(({ event }) => ({
      who: event.name,
      staffIcon: "shield",
      text: [`, del equipo de Estiba, ${event.action}`],
      meta: [event.reason.replace(/\.+$/, ""), `Hoy a las ${event.time}`]
        .filter(Boolean)
        .join(". "),
    }));

export function splitAlerts<T>(list: T[], limit: number) {
  return {
    visible: list.slice(0, limit),
    extra: Math.max(0, list.length - limit),
  };
}
