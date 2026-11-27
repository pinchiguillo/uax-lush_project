import type { BackofficeState } from "../backoffice";
import { events, teamActions } from "./audit";
import { accountManagers, accountPolicy, organizationCatalog, supportDurations } from "./catalog";
import { invoices } from "./billing";
import { organizationNotes } from "./notes";
import { organizationProfiles, organizations } from "./organizations";
import { people } from "./people";
import { defaultPreferences } from "./preferences";
import { currentStaff } from "./staff";
import { supportViews } from "./support";

export * from "./organizations";
export * from "./billing";
export * from "./audit";
export * from "./people";
export * from "./staff";
export * from "./notes";
export * from "./support";
export * from "./preferences";
export * from "./catalog";
export * from "./ids";

/* Estado para sembrar los tests (`backofficeConsumer.seed`): todo cargado, sin pasar por la API. */
export const fixtureState = (): Partial<BackofficeState> => {
  const loaded = { loaded: true, loading: false, stale: false, error: null };
  const keys = [
    "me",
    "catalog",
    "organizations",
    "invoices",
    "people",
    "teamActions",
    "audit:7",
    "audit:30",
    ...Object.keys(organizationProfiles).map((id) => `org:${id}`),
    ...Object.keys(supportViews).map((id) => `support:${id}`),
  ];
  return structuredClone({
    status: Object.fromEntries(keys.map((key) => [key, loaded])),
    currentStaff,
    preferences: defaultPreferences,
    organizationCatalog,
    accountManagers,
    accountPolicy,
    supportDurations,
    organizations,
    invoices,
    people,
    organizationProfiles,
    orgNotesById: organizationNotes,
    teamActions,
    events,
    eventsCount: events.length,
    eventsNext: null,
    supportViews,
  });
};
