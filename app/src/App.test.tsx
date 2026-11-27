import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it, vi } from "vitest";
import App, { SessionLoadError } from "./App";
import { api } from "./consumers/http";
import { sessionConsumer } from "./consumers/sessions";
import { meFixture } from "../tests/fixtures/session";

describe("Estiba routes", () => {
  beforeAll(async () => {
    await Promise.all([
      import("./pages/Dashboard"),
      import("./pages/Inventory"),
      import("./pages/Movements"),
      import("./pages/Lots"),
      import("./pages/Map"),
      import("./pages/Receipts"),
      import("./pages/Shipments"),
      import("./pages/Transfer"),
      import("./pages/Counts"),
      import("./pages/Reports"),
      import("./pages/Permissions"),
      import("./pages/OrganizationChooser"),
    ]);
    const routesToWarm = [
      "/",
      "/inventory",
      "/movements",
      "/lots",
      "/map",
      "/receipts",
      "/shipments",
      "/transfers/new",
      "/counts",
      "/reports",
      "/settings/people",
      "/organizations",
    ];
    for (const path of routesToWarm) {
      renderToString(
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>,
      );
    }
    await new Promise((resolve) => setTimeout(resolve, 20));
  });
  it("renders /", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Valor del inventario");
    expect(html).not.toContain("Get started");
  });
  it("renders /inventory", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/inventory"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Inventario");
    expect(html).not.toContain("Get started");
  });
  it("renders /movements", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/movements"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Movimientos");
    expect(html).toContain("MV-9482");
  });
  it("renders /lots", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/lots"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Lotes y caducidad");
    expect(html).toContain("LT-2603-F1");
  });
  it("renders /map", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/map"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Mapa del almacén");
    expect(html).not.toContain("Get started");
  });
  it("renders /receipts", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/receipts"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Recepciones");
    expect(html).toContain("RC-2290");
  });
  it("renders /shipments", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/shipments"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Expediciones");
    expect(html).toContain("EX-8841");
  });
  it("renders /transfers/new", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/transfers/new"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Nuevo traspaso");
    expect(html).not.toContain("Get started");
  });
  it("renders /counts", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/counts"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Recuentos");
    expect(html).toContain("CT-0109");
  });
  it("renders /reports", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/reports"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Informes");
    expect(html).toContain("Rendimiento por almacén");
  });
  it("renders /settings/people", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/settings/people"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Quién puede trabajar");
    expect(html).not.toContain("Get started");
  });
  it("provides shell navigation affordances to access organizations", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).not.toContain("Cerrar sesión / Acceso");
    expect(html).toContain("Menú de usuario");
    expect(html).toContain('href="/organizations"');
    expect(html).toContain("Lucía Martín");
  });
  it("renders /organizations (OrganizationChooser)", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/organizations"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Elige la organización con la que vas a trabajar");
    expect(html).toContain("Norvia Distribución");
    expect(html).toContain("Agroval Cooperativa");
  });
  it("sin membresías muestra el selector con invitaciones y «Crear organización»", async () => {
    vi.spyOn(api, "request").mockResolvedValueOnce({
      uuid: "u1", username: "l", email: "l@x.es", first_name: "Lucía", last_name: "Martín", last_organization: null,
      memberships: [],
      pending_invitations: [{ uuid: "i1", organization: { uuid: "o9", name: "Lumen Logística", logo_url: null }, role: "VIEWER" }],
    });
    await sessionConsumer.load();
    try {
      const html = renderToString(
        <MemoryRouter initialEntries={["/inventory"]}>
          <App />
        </MemoryRouter>,
      );
      expect(html).toContain("Crear organización");
      expect(html).toContain("Lumen Logística");
    } finally {
      // Vuelve a la sesión semilla del setup para no afectar a otros tests.
      vi.spyOn(api, "request").mockResolvedValueOnce(meFixture());
      await sessionConsumer.load();
      vi.restoreAllMocks();
    }
  });
});

describe("SessionLoadError", () => {
  it("muestra el error y el botón Reintentar", () => {
    const html = renderToString(<SessionLoadError message="No se pudo conectar con el servidor." onRetry={() => {}} />);
    expect(html).toContain("No se pudo conectar con el servidor.");
    expect(html).toContain("Reintentar");
  });
});
