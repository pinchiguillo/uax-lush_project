import { expect, it } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join, resolve } from "node:path";

const seedNames = /\b(?:MAD-01|BCN-02|VLC-03|SVQ-04|ORG-\d+|SOP-\d+|CJ-6040-DC|03-12-C|M-[ES]\d+)\b|Lucía Martín|Irene Campos|Jorge Ruiz|Marta Castro|Norvia|Agroval|Transportes Ferrán|lucia\.martin@example\.com/;

const files = (dir: string): string[] =>
  readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? files(join(dir, entry.name)) : [join(dir, entry.name)],
  );
const isTest = (file: string) => /\.test\.[jt]sx?$/.test(file);
const production = () => files(resolve("src")).filter((file) => /\.(?:ts|tsx|css)$/.test(file) && !isTest(file));

// Los fixtures y los nombres de la semilla solo existen en los tests: el código de producción no los conoce.
it("never imports fixtures outside tests", () => {
  for (const file of production()) {
    expect(readFileSync(file, "utf8"), file).not.toMatch(/(?:from\s*|import\s*\()["'][^"']*\/fixtures(?:\/[^"']*)?["']/);
  }
});

it("keeps seed names out of production code", () => {
  for (const file of production()) {
    expect(readFileSync(file, "utf8"), file).not.toMatch(seedNames);
  }
});

it("keeps the dev login and seed names out of the production bundle", () => {
  if (!existsSync(resolve("dist"))) return;
  for (const file of files(resolve("dist")).filter((name) => /\.(?:js|css|html)$/.test(name))) {
    const source = readFileSync(file, "utf8");
    expect(source, file).not.toMatch(/lushlocalclient|InitiateAuth|VITE_DEV_COGNITO/);
    expect(source, file).not.toMatch(seedNames);
  }
});
