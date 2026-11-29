import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

// App y backoffice reconocen algunas respuestas por su texto: el 409 que se reintenta, la versión de
// ajustes, el borrado protegido y la sesión de soporte terminada. Si el backend cambia uno de esos
// textos, el frontend deja de reconocerlo sin que falle nada: esto los fija.
// Vive en la app porque make tests la pasa en el host, con el repo entero; el backoffice va en su contenedor.
const read = (path: string) => readFileSync(new URL(`../../${path}`, import.meta.url), "utf8");
const constant = (file: string, pattern: RegExp) => read(file).match(pattern)?.[1];

describe("textos del backend que comparan los frontends", () => {
  it.each([
    ["app COLLISION", constant("app/src/consumers/http.ts", /const COLLISION = "([^"]+)";/), "backend/common/api.py"],
    ["app PROTECTED", constant("app/src/consumers/http.ts", /const PROTECTED = "([^"]+)";/), "backend/common/api.py"],
    ["app SETTINGS_VERSION", constant("app/src/consumers/http.ts", /const SETTINGS_VERSION = "([^"]+)";/), "backend/organizations/services.py"],
    ["backoffice COLLISION", constant("backoffice/src/consumers/http.ts", /const COLLISION = "([^"]+)";?/), "backend/common/api.py"],
    ["backoffice sesión de soporte", constant("backoffice/src/consumers/backoffice.ts", /serverDetail === "([^"]+)"/), "backend/staff/support.py"],
  ])("%s es el mismo texto que da la API", (_name, text, source) => {
    expect(text).toBeTruthy();
    expect(read(source)).toContain(`"${text}"`);
  });
});
