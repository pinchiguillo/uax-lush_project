import { expect, it } from "vitest";
import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
  it("rejects direct domain data imports and embedded record identifiers in every view", () => {
    for (const dir of ["src/pages", "src/components", "../backoffice/src/pages", "../backoffice/src/components", "../shared/ui/src"]) {
      for (const file of readdirSync(resolve(dir)).filter((name) => /\.tsx?$/.test(name))) {
        const source = readFileSync(resolve(dir, file), "utf8");
        expect(source, `${dir}/${file}`).not.toMatch(/(?:from\s*|import\s*\()["'][^"']*(?:\/data|\/fixtures|\/transfer|\/permissions)["']/);
        expect(source, `${dir}/${file}`).not.toMatch(/\b(?:MAD-01|BCN-02|VLC-03|SVQ-04|ORG-\d+|SOP-\d+|CJ-6040-DC|03-12-C|M-[ES]\d+)\b/);
        expect(source, `${dir}/${file}`).not.toMatch(/Lucía Martín|Irene Campos|Norvia Distribución|lucia\.martin@example\.com/);
      }
    }
  });

