/// <reference types="node" />
import { readdirSync, readFileSync } from "node:fs";
import { renderToString } from "react-dom/server";
import { matchPath, MemoryRouter, Route, Routes } from "react-router-dom";
import { afterEach, describe, expect, it, vi } from "vitest";
import { BackofficeShell } from "./components/BackofficeShell";
import { PreferencesDialog } from "./components/PreferencesDialog";
import App from "./App";
import { buildDashboard } from "./consumers/adapters";
import { backofficeConsumer } from "./consumers/backoffice";
import { SUPPORT_SESSION_ID, fixtureState } from "./consumers/fixtures";
import { ApiError } from "./consumers/http";
import {
  filterAuditEvents,
  filterInvoices,
  filterOrganizations,
  filterPeople,
  globalSearch,
  searchSummary,
  isNearLimit,
  searchPlaceholder,
  splitAlerts,
} from "./consumers/filters";
import { isFailing } from "./consumers/status";
import { ORG, UNKNOWN_ID } from "./consumers/testIds";
import { Audit } from "./pages/Audit";
import { Billing } from "./pages/Billing";
import { Dashboard } from "./pages/Dashboard";
import { OrganizationDetail } from "./pages/OrganizationDetail";
import { Organizations } from "./pages/Organizations";
import { People } from "./pages/People";
import { SupportSession } from "./pages/SupportSession";
import { SupportSetup } from "./pages/SupportSetup";

backofficeConsumer.seed(fixtureState());
const {
  events,
  invoices,
  organizationProfiles,
  organizations,
  people,
  supportViews,
} = backofficeConsumer.getSnapshot();
// La fecha de los fixtures: con la de hoy, sus pruebas ya habrían vencido.
const FIXTURE_NOW = new Date(2026, 9, 26, 12, 20);
const dashboard = buildDashboard(organizations, invoices, FIXTURE_NOW);

const shellRoutes = [
  { path: "/", element: <Dashboard /> },
  { path: "/organizations", element: <Organizations /> },
  { path: "/organizations/:id", element: <OrganizationDetail /> },
  { path: "/organizations/:id/support/new", element: <SupportSetup /> },
  { path: "/people", element: <People /> },
  { path: "/billing", element: <Billing /> },
  { path: "/audit", element: <Audit /> },
];

/* Rutas de App.tsx. /team y /settings son marcadores sin diseño. */
const knownPaths = [
  ...shellRoutes.map((r) => r.path),
  "/support-preview",
  "/team",
  "/settings",
];

const render = (url: string) =>
  renderToString(
    <MemoryRouter initialEntries={[url]}>
      <Routes>
        {shellRoutes.map((r) => (
          <Route
            key={r.path}
            path={r.path}
            element={<BackofficeShell>{r.element}</BackofficeShell>}
          />
        ))}
        <Route path="/support-preview" element={<SupportSession />} />
      </Routes>
    </MemoryRouter>,
  ).replaceAll("<!-- -->", "");

const pages: [string, string][] = [
  ["/", "Requiere atención"],
  ["/organizations", "Mostrando 1–12 de 14"],
  ["/organizations?status=En+prueba", "Mostrando 1–5 de 5"],
  [`/organizations/${ORG["ORG-0412"]}`, "Norvia Distribución, S.L."],
  [`/organizations/${ORG["ORG-0219"]}`, "Sin contacto principal"],
  [`/organizations/${UNKNOWN_ID}`, "No encontramos esta organización"],
  [`/organizations/${ORG["ORG-0412"]}/support/new`, "Entrar en solo lectura"],
  [`/organizations/${ORG["ORG-0738"]}/support/new`, "Sin personas para ver"],
  ["/people", "Escribe un nombre o un correo para buscar"],
  ["/people?q=jorg", "6 personas coinciden"],
  ["/billing", "FAC-2026-1342"],
  ["/audit", "9 acciones en los últimos 7 días"],
  [`/support-preview?session=${SUPPORT_SESSION_ID}`, "Sesión de soporte en"],
];

describe("BackofficeShell", () => {
  it("pinta el menú lateral del diseño", () => {
    const html = renderToString(
      <MemoryRouter>
        <BackofficeShell>
          <p>contenido</p>
        </BackofficeShell>
      </MemoryRouter>,
    );
    expect(html).toContain("Facturas y cobros");
    expect(html).toContain("contenido");
  });
});

describe("menú de cuenta", () => {
  it("el perfil es un desplegable cerrado por defecto", () => {
    const html = renderToString(
      <MemoryRouter>
        <BackofficeShell>
          <p>contenido</p>
        </BackofficeShell>
      </MemoryRouter>,
    );
    expect(html).toMatch(/aria-label="Tu cuenta[^>]*aria-expanded="false"/);
    expect(html).not.toContain("bo-account-menu");
  });
});

describe("rutas", () => {
  it.each(pages)("%s se renderiza", (url, text) => {
    expect(render(url)).toContain(text);
  });

  it.each(pages)("%s solo enlaza a rutas que existen", (url) => {
    const hrefs = [...render(url).matchAll(/href="(\/[^"]*)"/g)].map(
      (m) => m[1].replaceAll("&amp;", "&").split(/[?#]/)[0],
    );
    // La vista previa del cliente no enlaza a nada: terminar la sesión es un botón.
    if (!url.startsWith("/support-preview")) expect(hrefs.length).toBeGreaterThan(0);
    for (const href of hrefs) {
      expect(
        knownPaths.some((path) => matchPath(path, href)),
        `${href} no es una ruta`,
      ).toBe(true);
    }
  });

  it("la ficha muestra los datos de facturación una sola vez", () => {
    {
      const html = render(`/organizations/${ORG["ORG-0412"]}`);
      expect(html).toContain("Datos de facturación");
      expect(html).toContain("Av. de la Industria 14, 28823 Coslada (Madrid)");
      expect(html.split("Tarjeta acabada en 4242")).toHaveLength(2);
      expect(html.split("Norvia Distribución, S.L.")).toHaveLength(2);
    }
  });

  it("las rutas de organización usan el UUID, no el código", () => {
    for (const org of organizations) {
      expect(org.id).toMatch(
        /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
      );
      expect(org.code).toMatch(/^ORG-\d{4}$/);
    }
    const html = render("/organizations");
    for (const org of organizations.slice(0, 12)) {
      expect(html).toContain(`href="/organizations/${org.id}"`);
      expect(html).not.toContain(`/organizations/${org.code}`);
    }
    const ficha = render(`/organizations/${ORG["ORG-0412"]}`);
    expect(ficha).toContain(`/organizations/${ORG["ORG-0412"]}/support/new`);
    expect(ficha).not.toContain("/organizations/ORG-");
  });

  it.each([
    ["la ficha", "/organizations/ORG-0412"],
    ["soporte", "/organizations/ORG-0412/support/new"],
  ])("%s: un código ORG en la URL no resuelve", (_, url) => {
    const html = render(url);
    expect(html).not.toContain("Norvia Distribución");
    expect(html).not.toContain("Entrar en solo lectura");
    expect(html).toContain("No encontramos esta organización");
  });

  it("la ficha enlaza a las facturas de esa organización", () => {
    expect(render(`/organizations/${ORG["ORG-0466"]}`)).toContain(
      `href="/billing?organization=${ORG["ORG-0466"]}&amp;tab=all"`,
    );
  });

  it("Cobros filtra por id de organización y lee la pestaña de la URL", () => {
    const html = render(`/billing?organization=${ORG["ORG-0412"]}&tab=all`);
    expect(html).toContain("FAC-2026-1331");
    expect(html).not.toContain("FAC-2026-1342");
    expect(html).toContain("Norvia Distribución");
  });

  it("Personas arranca con el buscador vacío, sin selección ni panel", () => {
    const html = render("/people");
    expect(html).toMatch(/type="search"[^>]*value=""/);
    expect(html).not.toContain("is-selected");
    expect(html).not.toContain("Detalle de la persona");
    expect(html).not.toContain("has-pane");
    expect(html).toContain("Escribe un nombre o un correo para buscar");
    expect(html).toContain("Jorge Ruiz");
  });

  it("Personas con ?q= que no es un correo exacto solo filtra", () => {
    const html = render("/people?q=jorg");
    expect(html).toContain("6 personas coinciden");
    expect(html).not.toContain("is-selected");
    expect(html).not.toContain("Detalle de la persona");
  });

  it("Personas sin resultados muestra el estado vacío", () => {
    expect(render("/people?q=zzzz")).toContain("Nadie coincide con «zzzz»");
  });

  it("Personas abre la persona que llega del buscador global", () => {
    const html = render("/people?q=jorgina.sala%40example.com");
    expect(html).toContain("1 persona coincide");
    expect(html).toContain("is-selected");
    expect(html).toContain("Detalle de la persona");
    expect(html).toContain("Agroval Cooperativa");
    expect(html).not.toContain("Restablecer la verificación");
  });
});

describe("Tarjetas de información", () => {
  /* Entorno node: sin DOM, se leen las etiquetas de cada tarjeta. */
  const cards = (html: string) =>
    [...html.matchAll(/<(a|div)\b[^>]*class="es-stat"[^>]*>/g)].map((m) => {
      const tag = m[1];
      const start = m.index + m[0].length;
      const end = html.indexOf(`</${tag}>`, start);
      return {
        tag,
        href: m[0].match(/href="([^"]*)"/)?.[1].replaceAll("&amp;", "&"),
        inner: html.slice(start, end),
      };
    });

  it.each(["/", `/billing?organization=${ORG["ORG-0377"]}`])(
    "%s: cada tarjeta es un único enlace con Ver más",
    (url) => {
      const found = cards(render(url));
      expect(found.length).toBeGreaterThan(0);
      for (const card of found) {
        expect(card.tag).toBe("a");
        expect(card.inner).toContain("Ver más");
        expect(card.inner).not.toMatch(/<a[\s>]/);
      }
    },
  );

  it("Cobros: las tarjetas llevan a su pestaña y conservan la organización", () => {
    const hrefs = cards(render(`/billing?organization=${ORG["ORG-0377"]}`)).map(
      (c) => c.href,
    );
    expect(hrefs).toEqual([
      `/billing?organization=${ORG["ORG-0377"]}`,
      `/billing?organization=${ORG["ORG-0377"]}&tab=pending`,
    ]);
  });
});

describe("CSS de las páginas", () => {
  const dir = new URL("./pages/", import.meta.url);
  const files = readdirSync(dir).filter((file) => file.endsWith(".css"));

  /* Los CSS de las rutas ya visitadas siguen en el documento. */
  it.each(files)("%s va anidado en su raíz", (file) => {
    const css = readFileSync(new URL(file, dir), "utf8");
    let depth = 0;
    let selector = "";
    const atRules: boolean[] = [];
    const roots: string[] = [];
    for (const char of css.replace(/\/\*[\s\S]*?\*\//g, "")) {
      if (char === "{") {
        const atRule = selector.trim().startsWith("@");
        if (depth === 0 && !atRule) roots.push(selector.trim());
        if (!atRule) depth += 1;
        atRules.push(atRule);
        selector = "";
      } else if (char === "}") {
        if (!atRules.pop()) depth -= 1;
        selector = "";
      } else if (depth === 0) {
        selector += char;
      }
    }
    expect(roots.length).toBeGreaterThan(0);
    for (const root of roots) expect(root).toMatch(/\.page-[a-z-]+/);
  });

  it("la raíz de cada pantalla es de esa pantalla", () => {
    const setup = render(`/organizations/${ORG["ORG-0412"]}/support/new`);
    const session = render(`/support-preview?session=${SUPPORT_SESSION_ID}`);
    expect(setup).toContain("page-support-setup");
    expect(setup).not.toMatch(/class="page-support"/);
    expect(session).toMatch(/class="page-support"/);
    expect(session).not.toContain("page-support-setup");
  });
});

describe("datos entre pantallas", () => {
  const byId = new Map(organizations.map((o) => [o.id, o]));

  it("facturas, auditoría y personas apuntan a organizaciones reales", () => {
    const refs = [
      ...invoices.map((i) => [i.orgId, i.org]),
      ...events.map((e) => [e.orgId, e.org]),
      ...people.flatMap((p) => p.orgs.map((o) => [o.orgId, o.name])),
    ];
    for (const [id, name] of refs) expect(byId.get(id)?.name).toBe(name);
  });

  it("los enlaces de Inicio van a organizaciones que existen", () => {
    for (const { to } of dashboard.attention) {
      const id = matchPath("/organizations/:id", to)?.params.id;
      if (id) expect(byId.has(id)).toBe(true);
    }
    for (const trial of dashboard.trials)
      expect(byId.has(trial.orgId)).toBe(true);
  });

  it("las pruebas de Inicio acaban cuando dice su organización", () => {
    expect(dashboard.trials).toHaveLength(5);
    for (const { orgId, ends } of dashboard.trials)
      expect(byId.get(orgId)?.planNote).toBe(`Prueba hasta el ${ends}`);
  });

  it("cada ficha con perfil cuadra con su organización", () => {
    for (const [id, profile] of Object.entries(organizationProfiles)) {
      const org = byId.get(id);
      expect(org?.billingDetails.legalName.startsWith(`${org?.name},`)).toBe(true);
      expect(profile.warehouses).toHaveLength(org?.warehouses ?? -1);
    }
  });

  it("los límites de cada organización son los de su plan y cubren su uso", () => {
    const { organizationCatalog } = backofficeConsumer.getSnapshot();
    for (const org of organizations) {
      const plan = organizationCatalog.plans.find((p) => p.name === org.plan);
      expect([org.maxWh, org.maxPeople]).toEqual([plan?.warehouses, plan?.people]);
      expect(org.warehouses).toBeLessThanOrEqual(org.maxWh);
      expect(org.people).toBeLessThanOrEqual(org.maxPeople);
    }
  });

  it("los almacenes de cada persona son los de su organización", () => {
    for (const { orgId, warehouses } of people.flatMap((p) => p.orgs)) {
      const known = organizationProfiles[orgId]?.warehouses;
      for (const { code, tone } of known ? warehouses : []) {
        expect(known?.find((w) => w.code === code)?.tone).toBe(tone);
      }
    }
  });

  it("la sesión de soporte y su motivo son los que anota Auditoría", () => {
    const { session } = supportViews[SUPPORT_SESSION_ID];
    const entry = events.find(
      (e) => e.type === "Soporte" && e.orgId === session.orgId,
    );
    expect(entry?.action).toContain(session.person);
    expect(session.reason.toLowerCase()).toBe(
      `${entry?.ticket}: ${entry?.reason}`.toLowerCase(),
    );
  });

  it("el motivo del restablecimiento es el que anota Auditoría", () => {
    for (const { resetReason } of people.filter((p) => p.resetReason)) {
      const [ticket] = (resetReason ?? "").split(":");
      const entry = events.find((e) => e.ticket === ticket);
      expect(resetReason?.toLowerCase()).toBe(
        `${ticket}: ${entry?.reason}`.toLowerCase(),
      );
    }
  });

  it("Inicio, el menú y Cobros dan el mismo número de cobros fallidos", () => {
    const failed = invoices.filter(isFailing).length;
    expect(failed).toBe(6);
    expect(render("/billing")).toContain(
      `<span class="es-count es-count--danger" aria-hidden="true">${failed}</span>`,
    );
    expect(render("/")).toContain(
      `<span class="es-stat__value">${failed}</span>`,
    );
  });

  it("la factura que falla es de una organización en ese estado", () => {
    for (const invoice of invoices.filter(isFailing)) {
      expect(["Cobro fallido", "Suspendida", "Baja"]).toContain(
        byId.get(invoice.orgId)?.status,
      );
    }
  });
});

describe("filtros", () => {
  it("Alertas: 7 sin aviso, 8 con 1 más, 12 con 5 más", () => {
    const list = (n: number) => Array.from({ length: n }, (_, i) => i);
    expect(splitAlerts(list(7), 7)).toEqual({ visible: list(7), extra: 0 });
    expect(splitAlerts(list(8), 7).extra).toBe(1);
    const twelve = splitAlerts(list(12), 7);
    expect(twelve.extra).toBe(5);
    expect(twelve.visible).toHaveLength(7);
  });

  it("Organizaciones: estado, plan, gestor y provincia se combinan", () => {
    const ids = (f: Parameters<typeof filterOrganizations>[1]) =>
      filterOrganizations(organizations, f).map((o) => o.code);
    expect(ids({ status: "Baja" })).toEqual(["ORG-0184"]);
    expect(ids({ plan: "Básico", owner: "Óscar Pita" })).toEqual([
      "ORG-0466",
      "ORG-0731",
      "ORG-0184",
    ]);
    expect(ids({ province: "Valencia", status: "Activa" })).toEqual([
      "ORG-0377",
    ]);
  });

  it("toda organización tiene gestor de cuenta", () => {
    for (const o of organizations) expect(o.owner.trim()).not.toBe("");
  });

  it("Organizaciones: la búsqueda ignora tildes y mira CIF y código", () => {
    const hit = (query: string) =>
      filterOrganizations(organizations, { query }).map((o) => o.code);
    expect(hit("norvia")).toEqual(["ORG-0412"]);
    expect(hit(" FRIO ")).toEqual(["ORG-0219"]);
    expect(hit("b15392847")).toEqual(["ORG-0341"]);
    expect(hit("org-0341")).toEqual(["ORG-0341"]);
    expect(hit("zzzz")).toEqual([]);
  });

  it("cerca del límite: 90 % o más, sin contar los límites de 1", () => {
    expect(isNearLimit(9, 10)).toBe(true);
    expect(isNearLimit(8, 10)).toBe(false);
    expect(isNearLimit(1, 1)).toBe(false);
    expect(
      filterOrganizations(organizations, { near: true }).map((o) => o.code),
    ).toEqual(["ORG-0341", "ORG-0377", "ORG-0738"]);
  });

  it("Cobros: pestañas y organización", () => {
    const codes = (...args: [Parameters<typeof filterInvoices>[1], string]) =>
      filterInvoices(invoices, ...args, true).map((i) => i.code);
    expect(codes("paid", "")).toEqual(["FAC-2026-1331", "FAC-2026-1298"]);
    expect(codes("pending", ORG["ORG-0377"])).toEqual(["FAC-2026-1412"]);
    expect(codes("failed", ORG["ORG-0412"])).toEqual([]);
    expect(codes("all", "")).toHaveLength(invoices.length);
  });

  it("Cobros: los fallidos se ordenan por próximo intento", () => {
    const next = (asc: boolean) =>
      filterInvoices(invoices, "failed", "", asc).map((i) => i.next);
    expect(next(true)).toEqual([
      "27 oct",
      "28 oct",
      "29 oct",
      "30 oct",
      "",
      "",
    ]);
    expect(next(false)).toEqual([
      "",
      "",
      "30 oct",
      "29 oct",
      "28 oct",
      "27 oct",
    ]);
  });

  it("Personas: busca en nombre y correo sin tildes", () => {
    expect(filterPeople(people, "jorg")).toHaveLength(6);
    expect(filterPeople(people, "JORGÉ VIDAL").map((p) => p.email)).toEqual([
      "jorge.vidal@example.com",
    ]);
    expect(filterPeople(people, "jruizprieto").map((p) => p.email)).toEqual([
      "jruizprieto@example.com",
    ]);
    expect(filterPeople(people, "")).toHaveLength(people.length);
  });

  it("Auditoría: persona, organización, tipo y búsqueda", () => {
    const shown = (f: Parameters<typeof filterAuditEvents>[1]) =>
      filterAuditEvents(events, f).length;
    expect(shown({})).toBe(events.length);
    expect(shown({ who: "Marcos Gil" })).toBe(2);
    expect(shown({ org: "Norvia Distribución", type: "Seguridad" })).toBe(1);
    expect(shown({ query: "sop-2291" })).toBe(1);
    expect(shown({ query: "frio levante" })).toBe(1);
  });

  it("Auditoría avisa de lo parcial y de que aún carga, sin enseñar un recuento falso", () => {
    try {
      backofficeConsumer.seed({ eventsCount: events.length + 5 });
      const partial = render("/audit");
      expect(partial).toContain(`Las ${events.length} más recientes de ${events.length + 5}`);
      expect(partial).toContain("Cargar más");
      expect(render("/audit?q=sop-2291")).toContain(
        `entre las ${events.length} cargadas de ${events.length + 5}`,
      );
      backofficeConsumer.seed({ eventsPeriod: 30 });
      const other = render("/audit");
      expect(other).toContain("Cargando acciones");
      expect(other).not.toContain("0 acciones");
      expect(other).not.toContain("Sin acciones que mostrar");
    } finally {
      backofficeConsumer.seed(fixtureState());
    }
  });

  it("buscador global: cada resultado lleva a una pantalla con ese dato", () => {
    const search = (query: string) =>
      globalSearch(query, { organizations, people, invoices }).map((r) => r.to);
    expect(search("")).toEqual([]);
    expect(search("FAC-2026-1331")).toEqual([
      `/billing?organization=${ORG["ORG-0412"]}&tab=all`,
    ]);
    expect(search("B50234671")).toEqual([`/organizations/${ORG["ORG-0466"]}`]);
    expect(search("jorgina")).toEqual(["/people?q=jorgina.sala%40example.com"]);
    expect(search("ORG-0412")).toEqual([`/organizations/${ORG["ORG-0412"]}`]);
    expect(render(search("FAC-2026-1331")[0])).toContain("FAC-2026-1331");
  });
});

describe("buscador global: secciones", () => {
  const search = (query: string) =>
    globalSearch(query, backofficeConsumer.getSnapshot());

  it.each([
    ["inicio", "/"],
    ["organizaciones", "/organizations"],
    ["personas", "/people"],
    ["cobros", "/billing"],
    ["facturas", "/billing"],
    ["auditoria", "/audit"],
    ["equipo", "/team"],
    ["ajustes", "/settings"],
  ])("«%s» lleva primero a su sección", (query, to) => {
    expect(search(query)[0].to).toBe(to);
  });

  it("mientras se escribe, la sección va antes que los clientes", () => {
    expect(search("i")[0].label).toBe("Inicio");
    expect(search("in")[0].label).toBe("Inicio");
  });

  it("prefiere lo que empieza por el texto a lo que solo lo contiene", () => {
    const labels = search("nor").map((r) => r.label);
    expect(labels.indexOf("Norvia Distribución")).toBeLessThan(
      labels.indexOf("Farmadist Noroeste"),
    );
  });

  it("el código ORG se busca pero el resultado enlaza al UUID", () => {
    const [hit] = search("org-0412");
    expect(hit).toMatchObject({
      key: ORG["ORG-0412"],
      label: "Norvia Distribución",
      to: `/organizations/${ORG["ORG-0412"]}`,
    });
    expect(hit.to).not.toContain("ORG-");
  });

  it("sin texto no devuelve resultados", () => {
    expect(search("  ")).toEqual([]);
  });

  it.each([
    ["ajustes de", "/settings"],
    ["ajustes de la plataforma", "/settings"],
    ["facturas y", "/billing"],
    ["equipo de estiba", "/team"],
    ["y cobros", "/billing"],
  ])(
    "«%s»: el nombre con varias palabras encuentra la sección",
    (query, to) => {
      expect(search(query)[0].to).toBe(to);
    },
  );
});

describe("preferencias del buscador", () => {
  const all = backofficeConsumer.getSnapshot();
  const off = { organizations: false, people: false, invoices: false };
  const kinds = (query: string, scope: typeof off) =>
    globalSearch(query, all, scope).map((r) => r.sub?.split(/[ ,]/)[0]);

  it("excluye cada tipo por separado", () => {
    expect(kinds("norvia", { ...off, organizations: true })).toEqual([
      "Organización",
    ]);
    expect(kinds("jorge", { ...off, people: true })).toContain("Persona");
    expect(kinds("jorge", off)).toEqual([]);
    expect(kinds("FAC-2026", { ...off, invoices: true })).toContain("Factura");
    expect(kinds("FAC-2026", { ...off, people: true })).toEqual([]);
  });

  it("con todo excluido solo quedan las secciones", () => {
    expect(kinds("norvia", off)).toEqual([]);
    expect(kinds("inicio", off)).toEqual(["Sección"]);
    expect(kinds("ajustes de la plataforma", off)).toEqual(["Sección"]);
  });

  it("el texto del buscador solo promete lo que sigue activo", () => {
    expect(
      searchPlaceholder({ organizations: true, people: true, invoices: true }),
    ).toBe("Buscar organización, persona, CIF o factura");
    expect(searchPlaceholder({ ...off, organizations: true })).toBe(
      "Buscar organización o CIF",
    );
    expect(searchPlaceholder({ ...off, people: true, invoices: true })).toBe(
      "Buscar persona o factura",
    );
    expect(searchPlaceholder(off)).toBe("Buscar sección");
  });

  it("las opciones del buscador empiezan ocultas tras Editar", () => {
    const html = renderToString(
      <PreferencesDialog onClose={() => undefined} />,
    );
    expect(html).toContain("Editar");
    expect(html).toContain('aria-expanded="false"');
    expect(html).not.toContain('type="checkbox"');
    expect(html).not.toContain('role="switch"');
  });

  it("resume qué busca Ctrl K", () => {
    const off = { organizations: false, people: false, invoices: false };
    expect(searchSummary({ ...off, people: true, invoices: true })).toBe(
      "Ctrl K busca secciones, personas y facturas.",
    );
    expect(searchSummary({ ...off, organizations: true })).toBe(
      "Ctrl K busca secciones y organizaciones.",
    );
    expect(searchSummary(off)).toBe("Ctrl K solo busca secciones.");
  });
});

describe("Demos activas", () => {
  it("cada línea enlaza con la ficha de su organización", () => {
    vi.useFakeTimers({ now: FIXTURE_NOW, toFake: ["Date"] });
    const html = renderToString(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );
    vi.useRealTimers();
    expect(dashboard.trials.length).toBeGreaterThan(0);
    expect(html).toContain("Demos activas");
    expect(html).not.toContain("Pruebas en curso");
    for (const trial of dashboard.trials) {
      expect(html).toContain(`href="/organizations/${trial.orgId}"`);
    }
  });
});

describe("Últimas acciones del equipo", () => {
  it("cada línea abre su acción en Auditoría", () => {
    const html = renderToString(
      <MemoryRouter>
        <Dashboard />
      </MemoryRouter>,
    );
    for (const entry of backofficeConsumer.getSnapshot().teamActions) {
      expect(html).toContain(
        `href="/audit?q=${encodeURIComponent(entry.auditQuery)}"`,
      );
    }
  });

  it("cada búsqueda encuentra la acción en Auditoría", () => {
    const { teamActions, events } = backofficeConsumer.getSnapshot();
    for (const entry of teamActions) {
      const found = filterAuditEvents(events, { query: entry.auditQuery });
      expect(found.map((e) => e.name)).toContain(entry.name);
    }
  });
});

describe("arranque y permisos", () => {
  const failed = (status: number) => ({
    loaded: false,
    loading: false,
    stale: false,
    error: new ApiError(status),
  });
  const renderApp = (url: string) =>
    renderToString(
      <MemoryRouter initialEntries={[url]}>
        <App />
      </MemoryRouter>,
    ).replaceAll("<!-- -->", "");

  afterEach(() => backofficeConsumer.seed(fixtureState()));

  it("con todo cargado pinta el shell y la pantalla", () => {
    const html = renderApp("/billing");
    expect(html).toContain("Facturas y cobros");
  });

  it("mientras carga lo del arranque no hay shell", () => {
    backofficeConsumer.seed({ status: {} });
    const html = renderApp("/");
    expect(html).toContain("data-loading");
    expect(html).not.toContain("Facturas y cobros");
  });

  it("un 403 de /me da «sin acceso» y sin shell", () => {
    backofficeConsumer.seed({ status: { me: failed(403) } });
    const html = renderApp("/");
    expect(html).toContain("Esta cuenta no tiene acceso al backoffice");
    expect(html).toContain("Cerrar sesión");
    expect(html).not.toContain("Facturas y cobros");
  });

  it("otro fallo en el arranque ofrece Reintentar", () => {
    backofficeConsumer.seed({ status: { me: failed(500) } });
    const html = renderApp("/");
    expect(html).toContain("No se han podido cargar los datos");
    expect(html).toContain("Reintentar");
    expect(html).not.toContain("sin acceso");
  });

  it("un 403 en una pantalla deja el shell y avisa", () => {
    backofficeConsumer.seed({ status: { ...fixtureState().status, people: failed(403) } });
    const html = renderApp("/people");
    expect(html).toContain("Facturas y cobros");
    expect(html).toContain("No tienes permiso para hacer esto con tu rol.");
    expect(html).toContain("Reintentar");
  });
});

describe("botones según el rol", () => {
  const as = (role: string, url: string) => {
    backofficeConsumer.seed({
      currentStaff: { ...fixtureState().currentStaff!, roles: [role] },
    });
    return render(url);
  };
  const active = people.find((p) => p.status === "Activa")!;
  const ficha = `/organizations/${ORG["ORG-0412"]}`;
  const admin = (url: string) => as("staff:admin", url);

  afterEach(() => backofficeConsumer.seed(fixtureState()));

  it("admin ve todos los botones", () => {
    expect(admin("/organizations")).toContain("Añadir organización");
    const html = admin(ficha);
    expect(html).toContain("Gestionar organización");
    expect(html).toContain("Entrar como soporte");
    expect(html).toContain("datos de facturación</span>");
    expect(admin(`/people?q=${active.email}`)).toContain("Administrar");
    expect(admin("/billing")).toContain("Reintentar ahora");
  });

  it("el menú «Gestionar» lleva solo las opciones del rol", () => {
    const menu = (role: string) => {
      backofficeConsumer.seed({ currentStaff: { ...fixtureState().currentStaff!, roles: [role] } });
      return renderToString(
        <MemoryRouter initialEntries={[ficha]}>
          <Routes>
            <Route
              path="/organizations/:id"
              element={<BackofficeShell><OrganizationDetail initialMenuOpen /></BackofficeShell>}
            />
          </Routes>
        </MemoryRouter>,
      );
    };
    const opts = ["Cambiar de plan", "Solicitar traspaso de cuenta", "Exportar sus datos", "Suspender la organización"];
    const seen = (html: string) => opts.map((o) => html.includes(o));
    expect(seen(menu("staff:admin"))).toEqual([true, true, true, true]);
    expect(seen(menu("staff:billing"))).toEqual([true, false, false, true]);
  });

  it("soporte solo ve entrar como soporte y administrar personas", () => {
    const s = "staff:support";
    expect(as(s, "/organizations")).not.toContain("Añadir organización");
    const html = as(s, ficha);
    expect(html).toContain("Entrar como soporte");
    expect(html).not.toContain("Gestionar organización");
    expect(html).not.toContain("datos de facturación</span>");
    expect(as(s, `/people?q=${active.email}`)).toContain("Administrar");
    expect(as(s, "/billing")).not.toContain("Reintentar ahora");
  });

  it("sin rol de soporte, preparar soporte avisa y no ofrece entrar", () => {
    const html = as("staff:billing", `${ficha}/support/new`);
    expect(html).toContain("Necesitas el rol de soporte.");
    expect(html).not.toContain("Entrar en solo lectura");
    expect(as("staff:support", `${ficha}/support/new`)).toContain("Entrar en solo lectura");
  });

  it("cobros ve el menú, edita la facturación y reintenta, pero no entra como soporte ni administra personas", () => {
    const b = "staff:billing";
    expect(as(b, "/organizations")).not.toContain("Añadir organización");
    const html = as(b, ficha);
    expect(html).toContain("Gestionar organización");
    expect(html).toContain("datos de facturación</span>");
    expect(html).not.toContain("Entrar como soporte");
    expect(as(b, `/people?q=${active.email}`)).not.toContain("Administrar");
    expect(as(b, "/billing")).toContain("Reintentar ahora");
  });
});
