import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { beforeAll, describe, expect, it } from "vitest";
import App from "./App";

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
      import("./pages/Access"),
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
      "/login",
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
  it("renders /login", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/login"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Hola de nuevo");
    expect(html).not.toContain("Get started");
  });
  it("renders /register", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/register"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Crea tu cuenta");
    expect(html).not.toContain("Get started");
  });
  it("renders /mfa", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/mfa"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Escribe tu código");
    expect(html).not.toContain("Get started");
  });
  it("renders /reset-password", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/reset-password"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Crea una contraseña nueva");
    expect(html).not.toContain("Get started");
  });
  it("provides shell navigation affordances to access auth and organizations", () => {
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
});
