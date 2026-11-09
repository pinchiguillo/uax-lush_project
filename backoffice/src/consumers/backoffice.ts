import { useSyncExternalStore } from "react";
import * as seed from "./fixtures";
import {
  BILLING_FIELDS,
  BillingFieldError,
  ChangeFieldError,
  OrganizationFieldError,
  cleanBillingDetails,
  dayLabelAfter,
  duplicateCifMessage,
  nextOrganizationCode,
  normalizeCif,
  startingBillingDetails,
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
  ticketOf,
  validatePersonAction,
} from "./personActions";
import { LEGACY_STORAGE_KEY, migrateStorageV2 } from "./storageMigration";
import { isUuid, newUuid } from "./uuid";
import type { ChangeErrors } from "./organizationForm";
import type {
  AccountManager,
  AuditEvent,
  BillingDetails,
  ChangeEntry,
  CreatedOrganization,
  NewOrganizationInput,
  OrganizationChange,
  OrganizationNote,
  OrganizationRecord,
  PendingTransfer,
  PersonActionKind,
  PersonAlert,
  PersonChange,
  PersonEntry,
  TeamAction,
  Preferences,
  SearchPreferences,
  ThemePreference,
} from "../types";

/* v3: los ids de organizaciones y personas son UUID; la v2 se migra al arrancar. */
export const STORAGE_KEY = "estiba-backoffice-v3";

const initialState = () =>
  structuredClone({
    organizations: seed.organizations,
    organizationTotals: seed.organizationTotals,
    organizationCatalog: seed.organizationCatalog,
    accountManagers: seed.accountManagers,
    createdOrganizations: [] as CreatedOrganization[],
    organizationChanges: {} as Record<string, OrganizationChange>,
    changeLog: [] as ChangeEntry[],
    personChanges: {} as Record<string, PersonChange>,
    personLog: [] as PersonEntry[],
    organizationProfiles: seed.organizationProfiles,
    invoices: seed.invoices,
    billingTotals: seed.billingTotals,
    billingPolicy: seed.billingPolicy,
    accountPolicy: seed.accountPolicy,
    events: seed.events,
    auditTotal30Days: seed.auditTotal30Days,
    people: seed.people,
    peopleTotals: seed.peopleTotals,
    teamActions: seed.teamActions,
    dashboard: seed.dashboard,
    support: seed.support,
    currentStaff: seed.currentStaff,
    orgNotesById: seed.organizationNotes,
    preferences: seed.defaultPreferences,
  });

export type BackofficeState = ReturnType<typeof initialState>;

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const isTheme = (value: unknown): value is ThemePreference =>
  value === "light" || value === "dark" || value === "system";

const isNote = (value: unknown): value is OrganizationNote =>
  isRecord(value) &&
  typeof value.author === "string" &&
  typeof value.date === "string" &&
  typeof value.text === "string";

const isString = (value: unknown): value is string => typeof value === "string";
const isCount = (value: unknown): value is number =>
  typeof value === "number" && Number.isInteger(value) && value >= 0;

const isAuditEvent = (e: unknown): e is AuditEvent =>
  isRecord(e) &&
  [e.name, e.action, e.org, e.orgId, e.day, e.time, e.mode, e.extra, e.ticket, e.reason].every(isString) &&
  isCount(e.age);

const isTeamAction = (t: unknown): t is TeamAction =>
  isRecord(t) && [t.name, t.action, t.meta, t.auditQuery].every(isString);

const isCreated = (value: unknown): value is CreatedOrganization => {
  if (!isRecord(value)) return false;
  const { organization: o, admin, event, teamAction } = value;
  return (
    isRecord(o) &&
    isUuid(o.id) &&
    [o.code, o.name, o.cif, o.planNote, o.joined, o.last, o.province].every(isString) &&
    seed.accountManagers.some((m) => m.name === o.owner) &&
    seed.organizationCatalog.plans.some((p) => p.name === o.plan) &&
    (o.status === "Activa" || o.status === "En prueba") &&
    [o.warehouses, o.maxWh, o.people, o.maxPeople].every(isCount) &&
    isRecord(admin) &&
    isString(admin.name) &&
    isString(admin.email) &&
    isAuditEvent(event) &&
    event.type === "Cuenta" &&
    isTeamAction(teamAction)
  );
};

const TEAM_ACTIONS_SHOWN = 5;

const logTrace = (
  draft: BackofficeState,
  { event, teamAction }: { event: AuditEvent; teamAction?: TeamAction },
) => {
  draft.events.unshift(event);
  draft.auditTotal30Days += 1;
  if (teamAction)
    draft.teamActions = [teamAction, ...draft.teamActions].slice(
      0,
      TEAM_ACTIONS_SHOWN,
    );
};

const staffEvent = (
  draft: BackofficeState,
  { org, orgId, type, action, ticket = "", reason = "" }: Pick<AuditEvent, "org" | "orgId" | "type" | "action"> &
    Partial<Pick<AuditEvent, "ticket" | "reason">>,
): AuditEvent => ({
  name: draft.currentStaff.name,
  action,
  org,
  orgId,
  type,
  day: seed.todayEventDay,
  time: seed.nowTime,
  age: 0,
  mode: "",
  extra: "",
  ticket,
  reason: reason.trim(),
});

const staffAction = (
  draft: BackofficeState,
  action: string,
  auditQuery: string,
): TeamAction => ({
  name: draft.currentStaff.name,
  action,
  meta: "Ahora",
  auditQuery,
});

const applyCreated = (draft: BackofficeState, entry: CreatedOrganization) => {
  const { organization } = entry;
  draft.organizations.unshift({ ...organization });
  draft.organizationTotals.Todas += 1;
  draft.organizationTotals[organization.status] += 1;
  logTrace(draft, entry);
  draft.createdOrganizations.unshift(entry);
};

const isChangeEntry = (value: unknown): value is ChangeEntry => {
  if (!isRecord(value)) return false;
  const { orgId, event, teamAction } = value;
  return (
    isString(orgId) &&
    isAuditEvent(event) &&
    (event.type === "Plan" || event.type === "Cuenta") &&
    isTeamAction(teamAction)
  );
};

const readChangeLog = (stored: unknown): ChangeEntry[] =>
  Array.isArray(stored) ? stored.filter(isChangeEntry) : [];

const readTransfer = (value: unknown): PendingTransfer | undefined => {
  if (!isRecord(value)) return;
  const { to, requestedBy, reason, requestedOn, deadline } = value;
  if (
    !isString(requestedBy) ||
    !isString(reason) ||
    !isString(requestedOn) ||
    !isString(deadline) ||
    !seed.accountManagers.some((m) => m.name === to)
  )
    return;
  return { to: to as string, requestedBy, reason, requestedOn, deadline };
};

const readChanges = (stored: unknown) => {
  const changes: Record<string, OrganizationChange> = {};
  if (!isRecord(stored)) return changes;
  for (const [id, value] of Object.entries(stored)) {
    if (!isRecord(value)) continue;
    const change: OrganizationChange = {};
    const plan = seed.organizationCatalog.plans.find((p) => p.name === value.plan);
    if (plan && isCount(value.maxWh) && isCount(value.maxPeople)) {
      change.plan = plan.name;
      change.maxWh = value.maxWh;
      change.maxPeople = value.maxPeople;
    }
    const transfer = readTransfer(value.transfer);
    if (transfer) change.transfer = transfer;
    if (value.status === "Suspendida") change.status = "Suspendida";
    const billingDetails = readBilling(value.billingDetails);
    if (billingDetails) change.billingDetails = billingDetails;
    if (Object.keys(change).length) changes[id] = change;
  }
  return changes;
};

const applyChange = (
  draft: BackofficeState,
  orgId: string,
  change: OrganizationChange,
) => {
  const org = draft.organizations.find((o) => o.id === orgId);
  if (!org) return;
  if (change.status && org.status !== change.status) {
    draft.organizationTotals[org.status] -= 1;
    draft.organizationTotals[change.status] += 1;
  }
  Object.assign(org, change);
  draft.organizationChanges[orgId] = {
    ...draft.organizationChanges[orgId],
    ...change,
  };
};

const isPersonEntry = (value: unknown): value is PersonEntry => {
  if (!isRecord(value)) return false;
  const { personId, event, teamAction } = value;
  return (
    isString(personId) &&
    isAuditEvent(event) &&
    event.type === "Seguridad" &&
    (teamAction === undefined || isTeamAction(teamAction))
  );
};

const readPersonLog = (stored: unknown): PersonEntry[] =>
  Array.isArray(stored) ? stored.filter(isPersonEntry) : [];

const readPersonChange = (value: unknown): PersonChange | undefined => {
  if (!isRecord(value)) return;
  const { status, mfa, sessions, openSessions, alert, action } = value;
  if (
    (status !== "Activa" && status !== "Invitación pendiente" && status !== "Bloqueada") ||
    !isString(mfa) ||
    !isString(sessions) ||
    !isCount(openSessions) ||
    !isRecord(alert) ||
    !["", "success", "warning", "danger"].includes(alert.tone as string) ||
    !isString(alert.title) ||
    !isString(alert.text) ||
    !isRecord(action) ||
    !isString(action.label) ||
    !["reset-mfa", "password-link", "resend-invite", "unblock"].includes(action.kind as string) ||
    (action.primary !== undefined && typeof action.primary !== "boolean")
  )
    return;
  return {
    status,
    mfa,
    sessions,
    openSessions,
    alert: alert as unknown as PersonAlert,
    action: {
      label: action.label,
      kind: action.kind as PersonChange["action"]["kind"],
      ...(action.primary ? { primary: true } : {}),
    },
  };
};

const readPersonChanges = (stored: unknown) => {
  const changes: Record<string, PersonChange> = {};
  if (!isRecord(stored)) return changes;
  for (const [id, value] of Object.entries(stored)) {
    const change = readPersonChange(value);
    if (change) changes[id] = change;
  }
  return changes;
};

const applyPersonChange = (
  draft: BackofficeState,
  personId: string,
  change: PersonChange,
) => {
  const person = draft.people.find((p) => p.id === personId);
  if (!person) return;
  Object.assign(person, change);
  draft.personChanges[personId] = change;
};

const findOrganization = (draft: BackofficeState, orgId: string) => {
  const org = draft.organizations.find((o) => o.id === orgId);
  if (!org) throw Error("No existe esta organización.");
  return org;
};

const rejectChange = (errors: ChangeErrors) => {
  if (Object.keys(errors).length) throw new ChangeFieldError(errors);
};

const recordChange = (
  draft: BackofficeState,
  org: OrganizationRecord,
  type: AuditEvent["type"],
  action: string,
  teamAction: string,
  reason: string,
) => {
  const entry: ChangeEntry = {
    orgId: org.id,
    event: staffEvent(draft, { org: org.name, orgId: org.id, type, action, reason }),
    teamAction: staffAction(draft, teamAction, org.name),
  };
  logTrace(draft, entry);
  draft.changeLog.unshift(entry);
};

const restorePersonEntry = (draft: BackofficeState, entry: PersonEntry) => {
  logTrace(draft, entry);
  draft.personLog.unshift(entry);
};

const recordPersonAction = (
  draft: BackofficeState,
  person: BackofficeState["people"][number],
  action: string,
  reason: string,
) => {
  const ticket = ticketOf(reason);
  const entries: PersonEntry[] = person.orgs.map((o, i) => ({
    personId: person.id,
    event: staffEvent(draft, {
      org: o.name,
      orgId: o.orgId,
      type: "Seguridad",
      action,
      ticket,
      reason,
    }),
    ...(i === 0
      ? { teamAction: staffAction(draft, action, ticket || person.email) }
      : {}),
  }));
  for (const entry of entries.reverse()) restorePersonEntry(draft, entry);
};

const isTaken = (draft: BackofficeState, entry: CreatedOrganization) =>
  draft.organizations.some(
    (o) =>
      o.id === entry.organization.id ||
      o.code === entry.organization.code ||
      normalizeCif(o.cif) === normalizeCif(entry.organization.cif),
  );

const readBilling = (value: unknown): BillingDetails | undefined => {
  if (!isRecord(value) || !BILLING_FIELDS.every((key) => isString(value[key])))
    return;
  const details = value as unknown as BillingDetails;
  const clean = cleanBillingDetails(details);
  if (Object.keys(validateBillingDetails(clean, seed.organizationCatalog)).length)
    return;
  return clean;
};

const readCreated = (stored: unknown): CreatedOrganization[] =>
  Array.isArray(stored)
    ? stored.filter(isCreated).map((entry) => {
        const { organization, admin } = entry;
        return {
          ...entry,
          organization: {
            ...organization,
            billingDetails:
              readBilling(organization.billingDetails) ??
              startingBillingDetails(organization.name, organization.cif, admin.email),
          },
        };
      })
    : [];

const buildCreated = (
  draft: BackofficeState,
  input: NewOrganizationInput,
): CreatedOrganization => {
  const catalog = draft.organizationCatalog;
  const errors = validateOrganization(
    input,
    catalog,
    draft.accountManagers.map((m) => m.name),
  );
  const cif = normalizeCif(input.cif);
  if (!errors.cif && draft.organizations.some((o) => normalizeCif(o.cif) === cif))
    errors.cif = duplicateCifMessage;
  if (Object.keys(errors).length) throw new OrganizationFieldError(errors);

  const plan = catalog.plans.find((p) => p.name === input.plan)!;
  const trial = input.start === "En prueba";
  const name = input.name.trim().replace(/\s+/g, " ");
  const id = newUuid();
  const code = nextOrganizationCode(draft.organizations.map((o) => o.code));
  const adminEmail = input.adminEmail.trim().toLowerCase();
  const organization: OrganizationRecord = {
    id,
    code,
    name,
    cif,
    plan: plan.name,
    planNote: trial ? `Prueba hasta el ${catalog.trialEnds}` : "",
    status: input.start,
    warehouses: 0,
    maxWh: plan.warehouses,
    people: 1,
    maxPeople: plan.people,
    joined: seed.todayLabel,
    last: "Ahora",
    owner: input.owner,
    province: input.province,
    billingDetails: startingBillingDetails(name, cif, adminEmail),
  };
  return {
    organization,
    admin: {
      name: input.adminName.trim().replace(/\s+/g, " "),
      email: adminEmail,
    },
    event: staffEvent(draft, {
      org: name,
      orgId: id,
      type: "Cuenta",
      action: trial
        ? `creó la organización en prueba hasta el ${catalog.trialEnds}`
        : `creó la organización con el plan ${plan.name}`,
    }),
    teamAction: staffAction(draft, `creó la organización ${name}`, name),
  };
};

const readPreferences = (stored: unknown, base: Preferences): Preferences => {
  const saved = isRecord(stored) ? stored : {};
  const search = isRecord(saved.search) ? saved.search : {};
  const flag = (key: keyof SearchPreferences) => {
    const value = search[key];
    return typeof value === "boolean" ? value : base.search[key];
  };
  return {
    theme: isTheme(saved.theme) ? saved.theme : base.theme,
    search: {
      organizations: flag("organizations"),
      people: flag("people"),
      invoices: flag("invoices"),
    },
  };
};

const readNotes = (stored: unknown) =>
  Object.fromEntries(
    Object.entries(isRecord(stored) ? stored : {}).flatMap(([id, notes]) =>
      Array.isArray(notes) ? [[id, notes.filter(isNote)]] : [],
    ),
  );

/* Solo se guarda lo que crea o escribe el equipo; lo demás sale de las semillas. */
const persisted = (state: BackofficeState) => ({
  orgNotesById: state.orgNotesById,
  preferences: state.preferences,
  createdOrganizations: state.createdOrganizations,
  organizationChanges: state.organizationChanges,
  changeLog: state.changeLog,
  personChanges: state.personChanges,
  personLog: state.personLog,
});

/* Sin v3 pero con v2, convierte los ids antiguos a UUID; migrated avisa de que hay que guardar. */
const readStored = () => {
  if (typeof localStorage === "undefined") return { stored: null, migrated: false };
  const saved = localStorage.getItem(STORAGE_KEY);
  if (saved) return { stored: JSON.parse(saved), migrated: false };
  const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
  if (!legacy) return { stored: null, migrated: false };
  let parsed: unknown = null;
  try {
    parsed = JSON.parse(legacy);
  } catch {
    /* v2 ilegible: se descarta y se guarda v3 con las semillas. */
  }
  return {
    stored:
      parsed === null
        ? null
        : migrateStorageV2(parsed, {
            organizations: seed.organizationIds,
            people: seed.personIds,
          }),
    migrated: true,
  };
};

let snapshot: BackofficeState = initialState();
let migrated = false;
try {
  const read = readStored();
  const stored = read.stored;
  migrated = read.migrated;
  snapshot = {
    ...snapshot,
    orgNotesById: {
      ...snapshot.orgNotesById,
      ...readNotes(stored?.orgNotesById),
    },
    preferences: readPreferences(stored?.preferences, snapshot.preferences),
  };
  for (const entry of readCreated(stored?.createdOrganizations).reverse()) {
    if (!isTaken(snapshot, entry)) applyCreated(snapshot, entry);
  }
  for (const [id, change] of Object.entries(readChanges(stored?.organizationChanges))) {
    if (change.transfer?.to === snapshot.organizations.find((o) => o.id === id)?.owner)
      delete change.transfer;
    applyChange(snapshot, id, change);
  }
  for (const [id, change] of Object.entries(readPersonChanges(stored?.personChanges)))
    applyPersonChange(snapshot, id, change);
  for (const entry of readPersonLog(stored?.personLog).reverse()) {
    if (!snapshot.personChanges[entry.personId]) continue;
    restorePersonEntry(snapshot, entry);
  }
  for (const entry of readChangeLog(stored?.changeLog).reverse()) {
    if (!snapshot.organizations.some((o) => o.id === entry.orgId)) continue;
    logTrace(snapshot, entry);
    snapshot.changeLog.unshift(entry);
  }
} catch {
  /* Unreadable cache falls back to initial seed. */
}
if (migrated) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted(snapshot)));
    localStorage.removeItem(LEGACY_STORAGE_KEY);
  } catch {
    /* Sin poder guardar, la v2 se queda y se vuelve a migrar en el próximo arranque. */
  }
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
  async mutate(
    change: (draft: BackofficeState) => void,
    { mustPersist = true } = {},
  ) {
    await Promise.resolve();
    const draft = structuredClone(snapshot);
    change(draft);
    try {
      if (typeof localStorage !== "undefined") {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(persisted(draft)));
      }
    } catch (error) {
      if (mustPersist) throw error;
    }
    snapshot = draft;
    listeners.forEach((l) => l());
  },

  async addOrganizationNote(orgId: string, note: string) {
    const clean = note.trim();
    if (!clean) throw Error("Escribe el contenido de la nota.");
    await this.mutate((d) => {
      const current = d.orgNotesById[orgId] || [];
      d.orgNotesById[orgId] = [
        ...current,
        { author: d.currentStaff.name, date: seed.todayLabel, text: clean },
      ];
    });
  },

  async createOrganization(input: NewOrganizationInput) {
    let created: CreatedOrganization | undefined;
    await this.mutate((d) => {
      created = buildCreated(d, input);
      applyCreated(d, created);
    });
    return created!.organization;
  },

  async updateOrganization(
    orgId: string,
    change: (draft: BackofficeState, org: OrganizationRecord) => void,
  ) {
    let changed: OrganizationRecord | undefined;
    await this.mutate((d) => {
      changed = findOrganization(d, orgId);
      change(d, changed);
    });
    return changed!;
  },

  changeOrganizationPlan(orgId: string, planName: string, reason: string) {
    return this.updateOrganization(orgId, (d, org) => {
      rejectChange(validatePlanChange(org, planName, reason, d.organizationCatalog));
      const plan = d.organizationCatalog.plans.find((p) => p.name === planName)!;
      const previous = org.plan;
      applyChange(d, orgId, {
        plan: plan.name,
        maxWh: plan.warehouses,
        maxPeople: plan.people,
      });
      recordChange(
        d,
        org,
        "Plan",
        `cambió el plan de ${previous} a ${plan.name}`,
        `cambió el plan de ${org.name} a ${plan.name}`,
        reason,
      );
    });
  },

  updateBillingDetails(orgId: string, details: BillingDetails) {
    return this.updateOrganization(orgId, (d, org) => {
      const errors = validateBillingDetails(details, d.organizationCatalog);
      if (Object.keys(errors).length) throw new BillingFieldError(errors);
      const clean = cleanBillingDetails(details);
      if (BILLING_FIELDS.every((key) => clean[key] === org.billingDetails[key]))
        return;
      applyChange(d, orgId, { billingDetails: clean });
      recordChange(
        d,
        org,
        "Cuenta",
        "actualizó los datos de facturación",
        `actualizó los datos de facturación de ${org.name}`,
        "",
      );
    });
  },

  requestOwnerTransfer(orgId: string, owner: string, reason: string) {
    return this.updateOrganization(orgId, (d, org) => {
      rejectChange(validateOwnerChange(org, owner, d.accountManagers.map((m) => m.name)));
      if (org.transfer)
        throw Error(`Ya hay un traspaso pendiente a ${org.transfer.to}.`);
      applyChange(d, orgId, {
        transfer: {
          to: owner,
          requestedBy: d.currentStaff.name,
          reason: reason.trim(),
          requestedOn: seed.todayLabel,
          deadline: dayLabelAfter(seed.todayLabel, d.accountPolicy.ownerTransferDays),
        },
      });
      recordChange(
        d,
        org,
        "Cuenta",
        `solicitó el traspaso de la cuenta de ${org.owner} a ${owner}`,
        `solicitó pasar la cuenta de ${org.name} a ${owner}`,
        reason,
      );
    });
  },

  cancelOwnerTransfer(orgId: string) {
    return this.updateOrganization(orgId, (d, org) => {
      const pending = org.transfer;
      if (!pending) throw Error("No hay ningún traspaso pendiente.");
      delete org.transfer;
      const rest = { ...d.organizationChanges[orgId] };
      delete rest.transfer;
      if (Object.keys(rest).length) d.organizationChanges[orgId] = rest;
      else delete d.organizationChanges[orgId];
      recordChange(
        d,
        org,
        "Cuenta",
        `canceló el traspaso de la cuenta de ${org.owner} a ${pending.to}`,
        `canceló el traspaso de ${org.name} a ${pending.to}`,
        "",
      );
    });
  },

  suspendOrganization(orgId: string, reason: string) {
    return this.updateOrganization(orgId, (d, org) => {
      const blocked = suspendBlockedMessage(org.status);
      if (blocked) throw Error(blocked);
      rejectChange(validateSuspension(reason));
      applyChange(d, orgId, { status: "Suspendida" });
      recordChange(
        d,
        org,
        "Cuenta",
        "suspendió la organización",
        `suspendió la organización ${org.name}`,
        reason,
      );
    });
  },

  async requestOrganizationExport(orgId: string) {
    let manager: AccountManager | undefined;
    await this.mutate((d) => {
      const org = findOrganization(d, orgId);
      manager = d.accountManagers.find((m) => m.name === org.owner);
      if (!manager) throw Error("Esta organización no tiene gestor con correo.");
      recordChange(
        d,
        org,
        "Cuenta",
        `pidió exportar los datos de la organización, para el correo de ${manager.name}`,
        `pidió exportar los datos de ${org.name}`,
        "",
      );
    });
    return manager!;
  },

  async retryInvoice(code: string) {
    const inv = snapshot.invoices.find((i) => i.code === code);
    if (!inv || !inv.next)
      throw Error("Esta factura no admite más reintentos automáticos.");
    throw Error(
      `No se ha realizado ningún cobro. El reintento de ${code} necesita la integración de pagos del backend.`,
    );
  },

  async runPersonAction(
    personId: string,
    kind: PersonActionKind,
    reason: string,
    typedEmail = "",
  ) {
    let toast = "";
    await this.mutate((d) => {
      const person = d.people.find((p) => p.id === personId);
      if (!person) throw Error("No existe esta persona.");
      const blocked = personActionBlocked(person, kind);
      if (blocked) throw Error(blocked);
      const errors = validatePersonAction(person, kind, reason, typedEmail);
      if (Object.keys(errors).length) throw new PersonFieldError(errors);
      const outcome = personOutcome(
        person,
        kind,
        reason,
        d.currentStaff.name,
        seed.todayLabel,
      );
      applyPersonChange(d, personId, outcome.change);
      recordPersonAction(d, person, outcome.event, reason);
      toast = outcome.toast;
    });
    return toast;
  },

  async updatePreferences(change: Partial<Preferences>) {
    /* Sin almacenamiento, la preferencia vale para esta sesión. */
    await this.mutate(
      (d) => {
        d.preferences = { ...d.preferences, ...change };
      },
      { mustPersist: false },
    );
  },

  async signOut() {
    throw Error(
      "No se ha cerrado la sesión. El acceso al backoffice todavía no está conectado al backend.",
    );
  },
};

export function useBackoffice() {
  return useSyncExternalStore(
    backofficeConsumer.subscribe,
    backofficeConsumer.getSnapshot,
    backofficeConsumer.getSnapshot,
  );
}
