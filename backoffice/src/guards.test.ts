/// <reference types="node" />
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { posix } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { THEME_KEY } from "./consumers/backoffice";

const src = new URL("./", import.meta.url);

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
    expect(importsOf("App.test.tsx")).toContain("consumers/fixtures");
  });

  it.each(views)("%s no importa fixtures ni data", (file) => {
    expect(importsOf(file).filter((p) => isFixture(p) || isData(p))).toEqual([]);
  });

  it("solo los tests y los propios fixtures importan consumers/fixtures", () => {
    const offenders = everyFile.filter(
      (file) =>
        !/\.test\.tsx?$/.test(file) &&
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

describe("almacenamiento del consumer", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.resetModules();
  });

  it("al arrancar borra las claves con datos simulados y lee el tema guardado", async () => {
    const removed: string[] = [];
    vi.stubGlobal("localStorage", {
      getItem: (key: string) => (key === THEME_KEY ? "dark" : null),
      removeItem: (key: string) => removed.push(key),
    });
    vi.resetModules();
    const { backofficeConsumer } = await import("./consumers/backoffice");
    expect(removed).toEqual(["estiba-backoffice-v3", "estiba-backoffice-v2"]);
    expect(backofficeConsumer.getSnapshot().preferences.theme).toBe("dark");
  });

  it("sin almacenamiento arranca en claro", async () => {
    vi.stubGlobal("localStorage", {
      getItem: () => {
        throw Error("bloqueado");
      },
      removeItem: () => {
        throw Error("bloqueado");
      },
    });
    vi.resetModules();
    const { backofficeConsumer } = await import("./consumers/backoffice");
    expect(backofficeConsumer.getSnapshot().preferences.theme).toBe("light");
  });

  it.each([["azul"], [""], [null]])("tema guardado %j: arranca en claro", async (saved) => {
    vi.stubGlobal("localStorage", { getItem: () => saved, removeItem: () => undefined });
    vi.resetModules();
    const { backofficeConsumer } = await import("./consumers/backoffice");
    expect(backofficeConsumer.getSnapshot().preferences.theme).toBe("light");
  });
});

describe("tema antes del primer pintado", () => {
  const html = readFileSync(new URL("../index.html", src), "utf8");
  const script = /<script>([\s\S]*?)<\/script>/.exec(html)![1];

  const boot = (saved: string | null, systemDark = false) => {
    const root = { dataset: {} as Record<string, string> };
    new Function("localStorage", "matchMedia", "document", script)(
      { getItem: (key: string) => (key === THEME_KEY ? saved : null) },
      () => ({ matches: systemDark }),
      { documentElement: root },
    );
    return root.dataset.theme;
  };

  it("va antes que los scripts de módulo", () => {
    expect(html.indexOf("<script>")).toBeLessThan(
      html.indexOf('<script type="module"'),
    );
  });

  it("aplica el oscuro guardado", () => {
    expect(boot("dark")).toBe("dark");
  });

  it("la clave del script es la del consumer", () => {
    expect(script).toContain(`"${THEME_KEY}"`);
    expect(THEME_KEY).toBe("estiba-backoffice-theme");
  });

  it("Sistema sigue al sistema operativo", () => {
    expect(boot("system", true)).toBe("dark");
    expect(boot("system", false)).toBeUndefined();
  });

  it.each([
    ["claro", "light", true],
    ["tema desconocido", "azul", true],
    ["sin nada guardado", null, true],
  ])("%s: no toca el modo claro", (_, value, systemDark) => {
    expect(boot(value, systemDark)).toBeUndefined();
  });
});

/* El login de desarrollo (session.ts) tiene que desaparecer del bundle: solo corre con import.meta.env.DEV. */
describe("bundle de producción", () => {
  const dist = new URL("../dist/", src);

  it.skipIf(!existsSync(dist))("no contiene el login de desarrollo", () => {
    const files = readdirSync(dist, { recursive: true, encoding: "utf8" }).filter((file) =>
      /\.(js|css|html)$/.test(file),
    );
    expect(files.length).toBeGreaterThan(0);
    for (const file of files) {
      const text = readFileSync(new URL(file, dist), "utf8");
      for (const secret of ["InitiateAuth", "lushlocalclient", "VITE_DEV_COGNITO"])
        expect(text, `${file} contiene ${secret}`).not.toContain(secret);
    }
  });
});
