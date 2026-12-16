import { useSyncExternalStore } from "react";
import {
  adaptAuditEvent,
  adaptCatalog,
  adaptInvitation,
  adaptInvoice,
  adaptMe,
  adaptNote,
  adaptOrganization,
  adaptPerson,
  adaptProfile,
  adaptSupportClient,
  adaptSupportSession,
  adaptTeamAction,
  dayLabel,
  planCode,
} from "./adapters";
import type {
  ApiAuditEvent,
  ApiCatalog,
  ApiCognito,
  ApiInvitation,
  ApiInvoice,
  ApiMe,
  ApiNote,
  ApiOrganization,
  ApiOrganizationDetail,
  ApiPerson,
  ApiSupportClient,
  ApiSupportSession,
} from "./adapters";
import { isUuid } from "./uuid";
import { ApiError, api, apiAll, apiBlob, fieldErrors } from "./http";
import { logout } from "./session";
import {
  BILLING_FIELDS,
  BillingFieldError,
  ChangeFieldError,
  OrganizationFieldError,
  cleanBillingDetails,
  duplicateCifMessage,
  normalizeCif,
  suspendBlockedMessage,
  validateBillingDetails,
  validateOrganization,
  validateOwnerChange,
  validatePlanChange,
  validateSuspension,
} from "./organizationForm";
import {
  PersonFieldError,
  personActionBlocked,
  personOutcome,
  validatePersonAction,
} from "./personActions";
import type { ChangeErrors } from "./organizationForm";
import type {
  AccountManager,
  AuditEvent,
  BillingDetails,
  BillingField,
  ChangeField,
  DirectoryPerson,
  InvoiceRecord,
  NewOrganizationField,
  NewOrganizationInput,
  OrganizationCatalog,
  OrganizationNote,
  OrganizationProfile,
  OrganizationRecord,
  OrganizationStatus,
  PersonActionKind,
  PersonField,
  Preferences,
  StaffUser,
  TeamAction,
  ThemePreference,
} from "../types";
import type { SupportDuration, SupportView } from "../types/support";

/* Solo el tema se guarda en el navegador (lo lee index.html antes de pintar); el resto sale de la API. */
export const THEME_KEY = "estiba-backoffice-theme";

const readTheme = (): ThemePreference => {
  try {
    const theme = localStorage.getItem(THEME_KEY);
    return theme === "dark" || theme === "system" ? theme : "light";
  } catch {
    return "light";
  }
};

const writeTheme = (theme: ThemePreference) => {
  try {
    localStorage.setItem(THEME_KEY, theme);
  } catch {
    /* Sin almacenamiento, el tema vale para esta sesión. */
  }
};

/* Las claves anteriores guardaban datos simulados: ya no se leen. */
try {
  localStorage.removeItem("estiba-backoffice-v3");
  localStorage.removeItem("estiba-backoffice-v2");
} catch {
  /* Sin almacenamiento (o fuera del navegador) no hay nada que borrar. */
}

export interface ResourceStatus {
  loaded: boolean;
  loading: boolean;
  /* Caducado: se sigue mostrando el dato viejo mientras se recarga. */
  stale: boolean;
  error: ApiError | null;
}

export type OrganizationTotals = Record<"Todas" | OrganizationStatus, number>;

export interface BackofficeState {
  status: Record<string, ResourceStatus>;
  currentStaff: StaffUser;
  preferences: Preferences;
  organizationCatalog: OrganizationCatalog;
  accountManagers: AccountManager[];
  accountPolicy: { ownerTransferDays: number };
  supportDurations: SupportDuration[];
  organizations: OrganizationRecord[];
  organizationTotals: OrganizationTotals;
  invoices: InvoiceRecord[];
  people: DirectoryPerson[];
  organizationProfiles: Record<string, OrganizationProfile>;
  orgNotesById: Record<string, OrganizationNote[]>;
  teamActions: TeamAction[];
  events: AuditEvent[];
  /* Total de acciones del periodo cargado y días de ese periodo. */
  eventsCount: number;
  eventsPeriod: number;
  supportViews: Record<string, SupportView>;
}

const totalsOf = (list: OrganizationRecord[]): OrganizationTotals => {
  const totals: OrganizationTotals = {
    Todas: list.length,
    Activa: 0,
    "En prueba": 0,
    "Cobro fallido": 0,
    Suspendida: 0,
    Baja: 0,
  };
  for (const o of list) totals[o.status] += 1;
  return totals;
};

const initialState = (): BackofficeState => ({
  status: {},
  currentStaff: { id: "", name: "", email: "", role: "", roles: [] },
  preferences: {
    theme: readTheme(),
    search: { organizations: true, people: true, invoices: true },
  },
  organizationCatalog: { plans: [], provinces: [], trialEnds: "" },
  accountManagers: [],
  accountPolicy: { ownerTransferDays: 0 },
  supportDurations: [],
  organizations: [],
  organizationTotals: totalsOf([]),
  invoices: [],
  people: [],
  organizationProfiles: {},
  orgNotesById: {},
  teamActions: [],
  events: [],
  eventsCount: 0,
  eventsPeriod: 0,
  supportViews: {},
});

let snapshot: BackofficeState = initialState();
const listeners = new Set<() => void>();

const set = (change: (state: BackofficeState) => Partial<BackofficeState>) => {
  snapshot = { ...snapshot, ...change(snapshot) };
  listeners.forEach((l) => l());
};

const setStatus = (key: string, patch: Partial<ResourceStatus>) =>
  set((s) => ({
    status: {
      ...s.status,
      [key]: { ...(s.status[key] ?? { loaded: false, loading: false, stale: false, error: null }), ...patch },
    },
  }));

/* ---- Lecturas ---- */

type Patch = (state: BackofficeState) => Partial<BackofficeState>;
type Page<T> = { count: number; results: T[] };
type ApiPersonDetail = ApiPerson & { cognito: ApiCognito | null };

const AUDIT_PAGE = 200;

/* El primer día del periodo, a medianoche local: «Hoy» es 1 día y «7 días», 7. */
const sinceOf = (days: number, now: Date) =>
  new Date(now.getFullYear(), now.getMonth(), now.getDate() - (days - 1)).toISOString();

const upsertBy = <T extends { id: string }>(list: T[], item: T) =>
  list.some((x) => x.id === item.id) ? list.map((x) => (x.id === item.id ? item : x)) : [item, ...list];

/* Pone o actualiza la organización en la lista, en los totales y, si ya está cargado, en su perfil. */
const withOrganization = (s: BackofficeState, detail: ApiOrganizationDetail, now: Date) => {
  const org = adaptOrganization(detail, now);
  const organizations = upsertBy(s.organizations, org);
  const previous = s.organizationProfiles[org.id];
  return {
    organizations,
    organizationTotals: totalsOf(organizations),
    ...(previous && {
      organizationProfiles: {
        ...s.organizationProfiles,
        [org.id]: { ...adaptProfile(detail, [], now), activity: previous.activity },
      },
    }),
  };
};

async function fetchResource(key: string): Promise<Patch> {
  const now = new Date();
  const colon = key.indexOf(":");
  const kind = colon < 0 ? key : key.slice(0, colon);
  const id = colon < 0 ? "" : key.slice(colon + 1);
  switch (kind) {
    case "me": {
      const { staff, preferences } = adaptMe(await api<ApiMe>("me"));
      writeTheme(preferences.theme);
      return () => ({ currentStaff: staff, preferences });
    }
    case "catalog": {
      const c = adaptCatalog(await api<ApiCatalog>("catalog"), now);
      return () => ({
        organizationCatalog: c.organizationCatalog,
        accountManagers: c.accountManagers,
        accountPolicy: { ownerTransferDays: c.ownerTransferDays },
        supportDurations: c.supportDurations,
      });
    }
    case "organizations": {
      // shortcut: carga la lista completa; pasar a filtros de servidor cuando haya más de unas 1000 filas.
      // Se pagina por code, que no cambia entre páginas (el último acceso sí, si alguien entra), y
      // se ordena aquí como el servidor por defecto: último acceso primero, sin acceso al final.
      const list = (await apiAll<ApiOrganization>("organizations", { ordering: "code" })).sort(
        (a, b) =>
          (b.last_access_at ?? "").localeCompare(a.last_access_at ?? "") || a.code.localeCompare(b.code),
      );
      const organizations = list.map((o) => adaptOrganization(o, now));
      return () => ({ organizations, organizationTotals: totalsOf(organizations) });
    }
    case "invoices": {
      // shortcut: carga la lista completa; pasar a filtros de servidor cuando haya más de unas 1000 filas.
      const invoices = (await apiAll<ApiInvoice>("invoices")).map(adaptInvoice);
      return () => ({ invoices });
    }
    case "people": {
      // shortcut: carga la lista completa; pasar a filtros de servidor cuando haya más de unas 1000 filas.
      const [people, invitations] = await Promise.all([
        apiAll<ApiPerson>("people"),
        apiAll<ApiInvitation>("invitations"),
      ]);
      return (s) => {
        // El MFA solo viene con el detalle: se conserva el que ya se cargó.
        const mfa = new Map(s.people.map((p) => [p.id, p.mfa]));
        return {
          people: [
            ...people.map((p) => {
              const row = adaptPerson(p, now);
              return { ...row, mfa: mfa.get(row.id) ?? row.mfa };
            }),
            ...invitations.map(adaptInvitation),
          ],
        };
      };
    }
    case "org": {
      const [detail, notes, events] = await Promise.all([
        api<ApiOrganizationDetail>(`organizations/${id}`),
        api<ApiNote[]>(`organizations/${id}/notes`),
        api<Page<ApiAuditEvent>>("audit-events", { query: { organization: id, staff: 1, limit: 20 } }),
      ]);
      return (s) => ({
        ...withOrganization(s, detail, now),
        organizationProfiles: {
          ...s.organizationProfiles,
          [id]: adaptProfile(detail, events.results, now),
        },
        orgNotesById: { ...s.orgNotesById, [id]: notes.map(adaptNote) },
      });
    }
    case "person": {
      const p = await api<ApiPersonDetail>(`people/${id}`);
      const row = adaptPerson(p, now, p.cognito);
      return (s) => ({
        // El aviso de una acción recién hecha se queda hasta la próxima recarga.
        people: s.people.map((x) =>
          x.id !== id ? x : x.alert?.text ? { ...row, alert: x.alert } : row,
        ),
      });
    }
    case "teamActions": {
      const page = await api<Page<ApiAuditEvent>>("audit-events", { query: { staff: 1, limit: 5 } });
      return () => ({ teamActions: page.results.map((e) => adaptTeamAction(e, now)) });
    }
    case "audit": {
      const days = Number(id);
      const since = sinceOf(days, now);
      const page = await api<Page<ApiAuditEvent>>("audit-events", {
        query: { staff: 1, since, limit: AUDIT_PAGE },
      });
      return (s) => {
        auditCursor = { days, since, seq: page.results.at(-1)?.seq ?? 0 };
        return {
        events: page.results.map((e) => adaptAuditEvent(e, now)),
        eventsCount: page.count,
        eventsPeriod: days,
        // Solo vale el periodo cargado: los demás se piden de nuevo al elegirlos.
        status: Object.fromEntries(
          Object.entries(s.status).filter(([k]) => !k.startsWith("audit:") || k === key),
        ),
        };
      };
    }
    case "support": {
      // El id viene de la URL: sin validar, ?session=../x pediría otras rutas de la API.
      if (!isUuid(id)) throw new ApiError(404);
      const session = await api<ApiSupportSession>(`support-sessions/${id}`);
      const [client, detail] = await Promise.all([
        // La API solo sirve la vista del cliente mientras la sesión está abierta.
        session.active ? api<ApiSupportClient>(`support-sessions/${id}/client`) : null,
        api<ApiOrganizationDetail>(`organizations/${session.organization}`),
      ]);
      const person = detail.members.find((m) => m.uuid === session.person)?.name ?? "";
      return (s) => ({
        supportViews: {
          ...s.supportViews,
          [id]: {
            session: adaptSupportSession(session, person),
            client: client && adaptSupportClient(client, now),
          },
        },
      });
    }
    default:
      throw Error(`Recurso desconocido: ${key}`);
  }
}

/* Desde dónde sigue «Cargar más»: el mismo since y por seq, porque lo nuevo entra por la cabeza. */
let auditCursor = { days: 0, since: "", seq: 0 };

const inflight = new Map<string, Promise<void>>();
/* Recursos invalidados mientras se cargaban: lo que llega es de antes de la mutación. */
const dirty = new Set<string>();

const matches = (key: string, keys: string[]) =>
  keys.some((p) => (p.endsWith("*") ? key.startsWith(p.slice(0, -1)) : key === p));

function load(key: string): Promise<void> {
  const running = inflight.get(key);
  if (running) return running;
  setStatus(key, { loading: true, error: null });
  const run = fetchResource(key)
    .then(
      (patch) => {
        set(patch);
        setStatus(key, { loaded: true, loading: false, stale: dirty.has(key), error: null });
      },
      (error) => {
        // Un fallo que no es de la API (un adaptador ante un dato inesperado) no es un fallo de red.
        if (!(error instanceof ApiError)) console.error(error);
        // stale a false: si no, un recurso caducado que falla se pediría en bucle.
        setStatus(key, {
          loading: false,
          stale: false,
          error: error instanceof ApiError ? error : new ApiError(500),
        });
      },
    )
    .finally(() => {
      inflight.delete(key);
      // Invalidado durante el vuelo: la vista ya estaba esperando y no volvería a pedirlo.
      if (dirty.delete(key)) void load(key);
    });
  inflight.set(key, run);
  return run;
}

/* Marca como caducado lo ya cargado; `audit:*` vale para todos los periodos. */
const markStale = (keys: string[]) => {
  for (const k of inflight.keys()) if (matches(k, keys)) dirty.add(k);
  set((s) => ({
    status: Object.fromEntries(
      Object.entries(s.status).map(([k, v]) => [
        k,
        v.loaded && matches(k, keys) ? { ...v, stale: true, error: null } : v,
      ]),
    ),
  }));
};

/* Tras una mutación auditada: Inicio, Auditoría y la ficha vuelven a pedirse al verse. */
const auditedChange = (orgIds: string[] = []) =>
  markStale(["teamActions", "audit:*", ...orgIds.map((id) => `org:${id}`)]);

/* ---- Errores de campo del servidor ---- */

function failWith<K extends string>(
  error: unknown,
  map: Record<string, K>,
  Err: new (errors: Partial<Record<K, string>>) => Error,
): never {
  const errors = fieldErrors(error, map);
  throw errors ? new Err(errors) : error;
}

const ORGANIZATION_FIELDS: Record<string, NewOrganizationField> = {
  name: "name",
  cif: "cif",
  province: "province",
  plan: "plan",
  start: "start",
  account_manager: "owner",
  admin_email: "adminEmail",
};

const CHANGE_FIELDS: Record<string, ChangeField> = {
  plan: "plan",
  account_manager: "owner",
  reason: "reason",
};

const BILLING_SERVER_FIELDS: Record<string, BillingField> = {
  legal_name: "legalName",
  tax_id: "cif",
  fiscal_address: "address",
  postal_code: "postalCode",
  city: "city",
  province: "province",
  billing_email: "email",
  payment_method: "paymentMethod",
};

const PERSON_FIELDS: Record<string, PersonField> = { reason: "reason", email: "email" };

const rejectChange = (errors: ChangeErrors) => {
  if (Object.keys(errors).length) throw new ChangeFieldError(errors);
};

const findOrganization = (orgId: string) => {
  const org = snapshot.organizations.find((o) => o.id === orgId);
  if (!org) throw Error("No existe esta organización.");
  return org;
};

const ACTION_PATHS: Record<Exclude<PersonActionKind, "resend-invite">, string> = {
  "reset-mfa": "reset-mfa",
  "close-sessions": "close-sessions",
  "password-link": "password-reset",
  block: "block",
  unblock: "unblock",
};

const SEARCH_FIELDS = {
  organizations: "search_organizations",
  people: "search_people",
  invoices: "search_invoices",
} as const;

export const backofficeConsumer = {
  getSnapshot: () => snapshot,
  subscribe: (listener: () => void) => {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },

  /* Carga lo que falta o está caducado; comparte la petición si ya está en curso.
     Un recurso con error no se vuelve a pedir solo: para eso, retry(). */
  async ensure(...keys: string[]) {
    await Promise.all(
      keys
        .filter((key) => {
          const s = snapshot.status[key];
          return !s || (!s.error && (!s.loaded || s.stale));
        })
        .map(load),
    );
  },

  async retry(...keys: string[]) {
    await Promise.all(keys.map(load));
  },

  invalidate(...keys: string[]) {
    markStale(keys);
  },

  /* Solo para los tests: siembra el estado sin pasar por la API. */
  seed(partial: Partial<BackofficeState>) {
    set((s) => ({
      ...partial,
      organizationTotals: totalsOf(partial.organizations ?? s.organizations),
    }));
  },

  async loadMoreEvents() {
    const now = new Date();
    const cursor = auditCursor;
    if (cursor.days !== snapshot.eventsPeriod || !cursor.seq) return;
    const page = await api<Page<ApiAuditEvent>>("audit-events", {
      query: { staff: 1, since: cursor.since, before: cursor.seq, limit: AUDIT_PAGE },
    });
    // Si mientras tanto se cambió de periodo o se recargó, esta página ya no casa.
    if (auditCursor !== cursor) return;
    auditCursor = { ...cursor, seq: page.results.at(-1)?.seq ?? cursor.seq };
    set((s) => ({
      events: [...s.events, ...page.results.map((e) => adaptAuditEvent(e, now))],
      // count es lo que queda por debajo del cursor.
      eventsCount: s.events.length + page.count,
    }));
  },

  async addOrganizationNote(orgId: string, note: string) {
    const text = note.trim();
    if (!text) throw Error("Escribe el contenido de la nota.");
    const created = await api<ApiNote>(`organizations/${orgId}/notes`, {
      method: "POST",
      body: { text },
    });
    set((s) => ({
      orgNotesById: {
        ...s.orgNotesById,
        [orgId]: [...(s.orgNotesById[orgId] ?? []), adaptNote(created)],
      },
    }));
  },

  async createOrganization(input: NewOrganizationInput) {
    const { organizationCatalog: catalog, accountManagers, organizations } = snapshot;
    const errors = validateOrganization(
      input,
      catalog,
      accountManagers.map((m) => m.id),
    );
    const cif = normalizeCif(input.cif);
    if (!errors.cif && organizations.some((o) => normalizeCif(o.cif) === cif))
      errors.cif = duplicateCifMessage;
    if (Object.keys(errors).length) throw new OrganizationFieldError(errors);
    const detail = await api<ApiOrganizationDetail>("organizations", {
      method: "POST",
      body: {
        name: input.name.trim().replace(/\s+/g, " "),
        cif,
        province: input.province,
        plan: planCode(input.plan),
        start: input.start === "En prueba" ? "TRIAL" : "ACTIVE",
        account_manager: input.owner,
        admin_email: input.adminEmail.trim().toLowerCase(),
      },
    }).catch((e) => failWith(e, ORGANIZATION_FIELDS, OrganizationFieldError));
    set((s) => withOrganization(s, detail, new Date()));
    // El alta invita a la persona administradora: aparece en Personas.
    markStale(["people"]);
    auditedChange();
    return findOrganization(detail.uuid);
  },

  /* Una escritura sobre una organización: la API devuelve su ficha y se aplica tal cual. */
  async changeOrganization(
    orgId: string,
    path: string,
    options: { method: string; body?: unknown },
  ) {
    const detail = await api<ApiOrganizationDetail>(`organizations/${orgId}/${path}`, options);
    set((s) => withOrganization(s, detail, new Date()));
    auditedChange([orgId]);
    return findOrganization(orgId);
  },

  async changeOrganizationPlan(orgId: string, planName: string, reason: string) {
    const org = findOrganization(orgId);
    rejectChange(validatePlanChange(org, planName, reason, snapshot.organizationCatalog));
    return this.changeOrganization(orgId, "plan", {
      method: "POST",
      body: { plan: planCode(planName), reason: reason.trim() },
    }).catch((e) => failWith(e, CHANGE_FIELDS, ChangeFieldError));
  },

  async updateBillingDetails(orgId: string, details: BillingDetails) {
    const org = findOrganization(orgId);
    const errors = validateBillingDetails(details, snapshot.organizationCatalog);
    if (Object.keys(errors).length) throw new BillingFieldError(errors);
    const clean = cleanBillingDetails(details);
    if (BILLING_FIELDS.every((key) => clean[key] === org.billingDetails[key])) return org;
    try {
      return await this.changeOrganization(orgId, "billing-details", {
        method: "PUT",
        body: {
          legal_name: clean.legalName,
          tax_id: clean.cif,
          fiscal_address: clean.address,
          postal_code: clean.postalCode,
          city: clean.city,
          province: clean.province,
          billing_email: clean.email,
          payment_method: clean.paymentMethod,
          version: org.version,
        },
      });
    } catch (e) {
      // Otra persona los cambió: se recarga la ficha para que se vea la versión nueva.
      if (e instanceof ApiError && e.status === 409) this.invalidate(`org:${orgId}`);
      return failWith(e, BILLING_SERVER_FIELDS, BillingFieldError);
    }
  },

  async requestOwnerTransfer(orgId: string, owner: string, reason: string) {
    const org = findOrganization(orgId);
    rejectChange(
      validateOwnerChange(
        org,
        owner,
        snapshot.accountManagers.map((m) => m.id),
      ),
    );
    return this.changeOrganization(orgId, "owner-transfer", {
      method: "POST",
      body: { account_manager: owner, reason: reason.trim() },
    }).catch((e) => failWith(e, CHANGE_FIELDS, ChangeFieldError));
  },

  async cancelOwnerTransfer(orgId: string) {
    return this.changeOrganization(orgId, "owner-transfer", { method: "DELETE" });
  },

  async suspendOrganization(orgId: string, reason: string) {
    const org = findOrganization(orgId);
    const blocked = suspendBlockedMessage(org.status);
    if (blocked) throw Error(blocked);
    rejectChange(validateSuspension(reason));
    return this.changeOrganization(orgId, "suspend", {
      method: "POST",
      body: { reason: reason.trim() },
    }).catch((e) => failWith(e, CHANGE_FIELDS, ChangeFieldError));
  },

  /* El JSON de la exportación y su nombre de fichero; la descarga la hace quien lo pide. */
  async requestOrganizationExport(orgId: string) {
    const org = findOrganization(orgId);
    const blob = await apiBlob(`organizations/${orgId}/export`, { method: "POST" });
    auditedChange([orgId]);
    const today = new Date().toISOString().slice(0, 10).replaceAll("-", "");
    return { blob, filename: `${org.code}-${today}.json` };
  },

  async retryInvoice(invoiceId: string) {
    await api(`invoices/${invoiceId}/retry`, { method: "POST" });
  },

  async runPersonAction(
    personId: string,
    kind: PersonActionKind,
    reason: string,
    typedEmail = "",
  ) {
    const person = snapshot.people.find((p) => p.id === personId);
    if (!person) throw Error("No existe esta persona.");
    const blocked = personActionBlocked(person, kind);
    if (blocked) throw Error(blocked);
    const errors = validatePersonAction(person, kind, reason, typedEmail);
    if (Object.keys(errors).length) throw new PersonFieldError(errors);
    const now = new Date();
    const { alert, toast } = personOutcome(
      person,
      kind,
      reason,
      snapshot.currentStaff.name,
      dayLabel(now.toISOString()),
    );
    if (kind === "resend-invite") {
      const invitation = await api<ApiInvitation>(`invitations/${personId}/resend`, {
        method: "POST",
        body: { reason: reason.trim() },
      }).catch((e) => failWith(e, PERSON_FIELDS, PersonFieldError));
      const row = { ...adaptInvitation(invitation), alert };
      set((s) => ({ people: s.people.map((p) => (p.id === personId ? row : p)) }));
    } else {
      const updated = await api<ApiPerson>(`people/${personId}/${ACTION_PATHS[kind]}`, {
        method: "POST",
        body: { reason: reason.trim(), ...(kind === "block" && { email: typedEmail }) },
        // Cognito ya ha cambiado antes del fallo: repetirla daría un error engañoso.
        retry: false,
      }).catch((e) => failWith(e, PERSON_FIELDS, PersonFieldError));
      // La respuesta no trae Cognito: se conserva el MFA hasta recargar el detalle.
      const row = { ...adaptPerson(updated, now), mfa: person.mfa, alert };
      set((s) => ({ people: s.people.map((p) => (p.id === personId ? row : p)) }));
      this.invalidate(`person:${personId}`);
    }
    // La acción se audita en cada organización de la persona.
    auditedChange(person.orgs.map((o) => o.orgId));
    return toast;
  },

  async updatePreferences(change: Partial<Preferences>) {
    const previous = snapshot.preferences;
    const next = { ...previous, ...change };
    set(() => ({ preferences: next }));
    writeTheme(next.theme);
    try {
      await api("me", {
        method: "PATCH",
        body: {
          preferences: {
            theme: next.theme,
            ...Object.fromEntries(
              Object.entries(SEARCH_FIELDS).map(([scope, field]) => [
                field,
                next.search[scope as keyof Preferences["search"]],
              ]),
            ),
          },
        },
      });
    } catch (e) {
      set(() => ({ preferences: previous }));
      writeTheme(previous.theme);
      throw e;
    }
  },

  /* Abre una sesión de soporte con la persona elegida y devuelve su uuid. */
  async startSupportSession(
    orgId: string,
    person: { id: string; name: string },
    reason: string,
    minutes: number,
  ) {
    const session = await api<ApiSupportSession>("support-sessions", {
      method: "POST",
      body: { organization: orgId, person: person.id, reason: reason.trim(), minutes },
    });
    set((s) => ({
      supportViews: {
        ...s.supportViews,
        [session.uuid]: { session: adaptSupportSession(session, person.name), client: null },
      },
    }));
    auditedChange([orgId]);
    return session.uuid;
  },

  async endSupportSession(id: string) {
    const orgId = snapshot.supportViews[id]?.session.orgId;
    try {
      await api(`support-sessions/${id}/end`, { method: "POST" });
    } catch (e) {
      // Ya había terminado: el resultado es el que se quería. Otro 409 (una colisión) sí es un fallo.
      if (!(e instanceof ApiError && e.serverDetail === "La sesión de soporte ya ha terminado.")) throw e;
    }
    set((s) => {
      const view = s.supportViews[id];
      return view
        ? {
            supportViews: {
              ...s.supportViews,
              [id]: { session: { ...view.session, active: false }, client: null },
            },
          }
        : {};
    });
    auditedChange(orgId ? [orgId] : []);
  },

  async signOut() {
    logout();
  },
};

export function useBackoffice() {
  return useSyncExternalStore(
    backofficeConsumer.subscribe,
    backofficeConsumer.getSnapshot,
    backofficeConsumer.getSnapshot,
  );
}
