/*
 * Migración de la caché guardada de la v2 a la v3: los ids antiguos («ORG-0412», «jr»)
 * pasan a UUID. Trabaja sobre el JSON sin validar y descarta lo que no puede convertir,
 * igual que descarta lo inválido al leer. Sin dependencias de las semillas: la tabla
 * código -> UUID llega por parámetro.
 */
import { newUuid } from "./uuid";

export const LEGACY_STORAGE_KEY = "estiba-backoffice-v2";

export interface LegacyIdTables {
  organizations: Record<string, string>;
  people: Record<string, string>;
}

type Json = Record<string, unknown>;

const isRecord = (value: unknown): value is Json =>
  typeof value === "object" && value !== null && !Array.isArray(value);

const lookup = (table: Record<string, string>) => {
  const map = new Map(Object.entries(table));
  return (old: unknown) => (typeof old === "string" ? map.get(old) : undefined);
};

const entriesOf = (value: unknown) => (Array.isArray(value) ? value : []);

export function migrateStorageV2(stored: unknown, tables: LegacyIdTables): unknown {
  if (!isRecord(stored)) return stored;
  const seeded = lookup(tables.organizations);
  const person = lookup(tables.people);

  /* Las organizaciones creadas estrenan UUID y conservan su código. */
  const createdIds = new Map<string, string>();
  const created = entriesOf(stored.createdOrganizations).flatMap((entry) => {
    const record = isRecord(entry) ? entry.organization : undefined;
    if (!isRecord(entry) || !isRecord(record) || typeof record.id !== "string")
      return [];
    if (seeded(record.id) || createdIds.has(record.id)) return [];
    const id = newUuid();
    createdIds.set(record.id, id);
    return [
      {
        ...entry,
        organization: { ...record, id, code: record.id },
        event: isRecord(entry.event) ? { ...entry.event, orgId: id } : entry.event,
      },
    ];
  });
  const org = (old: unknown) =>
    seeded(old) ?? (typeof old === "string" ? createdIds.get(old) : undefined);

  const withEvent = (entry: Json) => {
    const orgId = isRecord(entry.event) ? org(entry.event.orgId) : undefined;
    return orgId && isRecord(entry.event)
      ? { ...entry, event: { ...entry.event, orgId } }
      : undefined;
  };

  const byKey = (value: unknown, map: (old: unknown) => string | undefined) =>
    Object.fromEntries(
      Object.entries(isRecord(value) ? value : {}).flatMap(([old, item]) => {
        const id = map(old);
        return id ? [[id, item]] : [];
      }),
    );

  return {
    ...stored,
    orgNotesById: byKey(stored.orgNotesById, org),
    createdOrganizations: created,
    organizationChanges: byKey(stored.organizationChanges, org),
    changeLog: entriesOf(stored.changeLog).flatMap((entry) => {
      const orgId = isRecord(entry) ? org(entry.orgId) : undefined;
      const mapped = orgId && isRecord(entry) ? withEvent(entry) : undefined;
      return mapped ? [{ ...mapped, orgId }] : [];
    }),
    personChanges: byKey(stored.personChanges, person),
    personLog: entriesOf(stored.personLog).flatMap((entry) => {
      const personId = isRecord(entry) ? person(entry.personId) : undefined;
      const mapped = personId && isRecord(entry) ? withEvent(entry) : undefined;
      return mapped ? [{ ...mapped, personId }] : [];
    }),
  };
}
