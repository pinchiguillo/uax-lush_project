/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { STORAGE_KEY } from "./consumers/backoffice";
import { LEGACY_STORAGE_KEY } from "./consumers/storageMigration";
import { ORG } from "./consumers/testIds";

const src = new URL("./", import.meta.url);
const CONSUMER = "consumers/backoffice.ts";

const sourcesIn = (dir: string) =>
  readdirSync(new URL(`${dir}/`, src), { recursive: true, encoding: "utf8" })
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => posix.join(dir, file));

const IMPORT =
  /(?:\bfrom\s*|\bimport\s*\(?\s*|\brequire\(\s*|\bimport\.meta\.glob(?:<[^>]*>)?\(\s*)["'](\.[^"']*)["']/g;

/* Rutas relativas a src de todo lo que importa un fichero. */
const importsOf = (file: string) =>
  [...readFileSync(new URL(file, src), "utf8").matchAll(IMPORT)].map((m) =>
    posix.join(posix.dirname(file), m[1]),
  );

const isUnder = (dir: string) => (path: string) =>
  path === dir || path.startsWith(`${dir}/`) || path.startsWith(`${dir}.`);
const isFixture = isUnder("consumers/fixtures");
const isData = isUnder("data");

const views = [...sourcesIn("pages"), ...sourcesIn("components")];
const everyFile = sourcesIn(".").filter((file) => file !== "guards.test.ts");

/* Lista del disco: import.meta.glob queda en la caché de vitest y no ve ficheros nuevos. */
const fixtureFiles = sourcesIn("consumers/fixtures").filter(
  (file) => !file.endsWith("/index.ts"),
);
const fixtureExports = (
  await Promise.all(
    fixtureFiles.map(async (file) => {
      const module = await import(/* @vite-ignore */ new URL(file, src).pathname);
      return Object.entries<unknown>(module).map(
        ([name, value]): [string, unknown] => [`${file}: ${name}`, value],
      );
    }),
  )
).flat();

describe("frontera de los datos", () => {
  it("no queda src/data", () => {
    expect(existsSync(new URL("data", src))).toBe(false);
  });

  it("el guardián ve los ficheros y los imports", () => {
    expect(views.length).toBeGreaterThan(0);
    expect(importsOf(CONSUMER)).toContain("consumers/fixtures");
  });

  it.each(views)("%s no importa fixtures ni data", (file) => {
    expect(importsOf(file).filter((p) => isFixture(p) || isData(p))).toEqual([]);
  });

  it("solo backoffice.ts importa consumers/fixtures", () => {
    const offenders = everyFile.filter(
      (file) =>
        file !== CONSUMER &&
        !isFixture(file) &&
        importsOf(file).some(isFixture),
    );
    expect(offenders).toEqual([]);
  });

  it("hay fixtures que comprobar", () => {
    expect(fixtureExports.length).toBeGreaterThan(0);
  });

  it.each(fixtureExports)("%s es serializable a JSON", (_, value) => {
    expect(JSON.parse(JSON.stringify(value))).toStrictEqual(value);
  });
});

describe("persistencia del consumer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("tras una mutación localStorage solo guarda notas, preferencias, lo creado y los cambios de organizaciones y personas", async () => {
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
    vi.resetModules();
    const { backofficeConsumer } = await import("./consumers/backoffice");

    await backofficeConsumer.addOrganizationNote(ORG["ORG-0412"], "Nota de prueba");

    expect(stored.size).toBe(1);
    const saved = JSON.parse([...stored.values()][0]);
    expect(Object.keys(saved)).toEqual([
      "orgNotesById",
      "preferences",
      "createdOrganizations",
      "organizationChanges",
      "changeLog",
      "personChanges",
      "personLog",
    ]);
    expect(saved.orgNotesById[ORG["ORG-0412"]].at(-1).text).toBe("Nota de prueba");
  });

  it("recupera las preferencias guardadas al arrancar", async () => {
    const stored = new Map<string, string>();
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => stored.get(key) ?? null,
      setItem: (key: string, value: string) => stored.set(key, value),
    });
    vi.resetModules();
    const first = await import("./consumers/backoffice");
    await first.backofficeConsumer.updatePreferences({
      theme: "dark",
      search: { organizations: true, people: false, invoices: false },
    });

    vi.resetModules();
    const second = await import("./consumers/backoffice");
    const { preferences } = second.backofficeConsumer.getSnapshot();
    expect(preferences.theme).toBe("dark");
    expect(preferences.search.people).toBe(false);
  });

  const bootWith = async (saved: string) => {
    vi.stubGlobal("localStorage", {
      getItem: () => saved,
      setItem: () => undefined,
    });
    vi.resetModules();
    return (await import("./consumers/backoffice")).backofficeConsumer;
  };

  const defaults = {
    theme: "light",
    search: { organizations: true, people: true, invoices: true },
  };

  it.each([
    ["JSON roto", "{no es json"],
    ["tema desconocido", '{"preferences":{"theme":"azul","search":null}}'],
    ["tema nulo", '{"preferences":{"theme":null,"search":[]}}'],
    ["preferencias sin forma", '{"preferences":["dark"]}'],
    ["búsqueda de texto", '{"preferences":{"search":"x"}}'],
    [
      "interruptores sin booleano",
      '{"preferences":{"search":{"people":0,"invoices":"no","otra":false}}}',
    ],
  ])("%s: arranca con los valores por defecto", async (_, saved) => {
    const consumer = await bootWith(saved);
    expect(consumer.getSnapshot().preferences).toEqual(defaults);
  });

  it("conserva lo válido de unas preferencias a medias", async () => {
    const consumer = await bootWith(
      '{"preferences":{"theme":"azul","search":{"people":false,"invoices":1}}}',
    );
    expect(consumer.getSnapshot().preferences).toEqual({
      theme: "light",
      search: { organizations: true, people: false, invoices: true },
    });
  });

  it("descarta las notas sin forma y deja las demás", async () => {
    const good = { author: "A", date: "1 oct", text: "Vale" };
    const consumer = await bootWith(
      JSON.stringify({
        orgNotesById: {
          [ORG["ORG-0412"]]: "x",
          [ORG["ORG-0466"]]: [good, null, 7],
        },
      }),
    );
    const { orgNotesById } = consumer.getSnapshot();
    expect(Array.isArray(orgNotesById[ORG["ORG-0412"]])).toBe(true);
    expect(orgNotesById[ORG["ORG-0466"]]).toEqual([good]);
  });

  it("sin poder guardar, la preferencia se aplica y la nota avisa", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => null,
      setItem: () => {
        throw Error("cuota");
      },
    });
    vi.resetModules();
    const { backofficeConsumer } = await import("./consumers/backoffice");

    await backofficeConsumer.updatePreferences({ theme: "dark" });
    expect(backofficeConsumer.getSnapshot().preferences.theme).toBe("dark");
    await expect(
      backofficeConsumer.addOrganizationNote(ORG["ORG-0412"], "Nota"),
    ).rejects.toThrow("cuota");
  });
});

describe("tema antes del primer pintado", () => {
  const html = readFileSync(new URL("../index.html", src), "utf8");
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1];

  const boot = (saved: string | null, systemDark = false, legacy: string | null = null) => {
    const root = { dataset: {} as Record<string, string> };
    new Function("localStorage", "matchMedia", "document", script)(
      {
        getItem: (key: string) =>
          key === STORAGE_KEY ? saved : key === LEGACY_STORAGE_KEY ? legacy : null,
      },
      () => ({ matches: systemDark }),
      { documentElement: root },
    );
    return root.dataset.theme;
  };
  const saved = (theme: unknown) => JSON.stringify({ preferences: { theme } });

  it("va antes que los scripts de módulo", () => {
    expect(html.indexOf("<script>")).toBeLessThan(
      html.indexOf('<script type="module"'),
    );
  });

  it("aplica el oscuro guardado", () => {
    expect(boot(saved("dark"))).toBe("dark");
  });

  it("la primera carga tras actualizar lee el tema de la v2", () => {
    expect(boot(null, false, saved("dark"))).toBe("dark");
    expect(boot(null, true, saved("system"))).toBe("dark");
    expect(boot(null, true, saved("light"))).toBeUndefined();
  });

  it("con v3, la v2 ya no cuenta", () => {
    expect(boot(saved("light"), true, saved("dark"))).toBeUndefined();
    expect(boot(saved("dark"), false, saved("light"))).toBe("dark");
  });

  it("las claves del script son las del consumer", () => {
    expect(script).toContain(`"${STORAGE_KEY}"`);
    expect(script).toContain(`"${LEGACY_STORAGE_KEY}"`);
    expect(STORAGE_KEY).toBe("estiba-backoffice-v3");
    expect(LEGACY_STORAGE_KEY).toBe("estiba-backoffice-v2");
  });

  it("Sistema sigue al sistema operativo", () => {
    expect(boot(saved("system"), true)).toBe("dark");
    expect(boot(saved("system"), false)).toBeUndefined();
  });

  it.each([
    ["claro", saved("light"), true],
    ["tema desconocido", saved("azul"), true],
    ["sin nada guardado", null, true],
    ["JSON roto", "{no es json", true],
  ])("%s: no toca el modo claro", (_, value, systemDark) => {
    expect(boot(value, systemDark)).toBeUndefined();
  });
});
