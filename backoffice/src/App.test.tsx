import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import App from "./App";

describe("Estiba routes", () => {
  it("renders /", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Organizaciones activas");
    expect(html).not.toContain("Get started");
  });
  it("renders /organizations", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/organizations"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Organizaciones");
    expect(html).not.toContain("Get started");
  });
  it("renders /organizations/ORG-0412", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/organizations/ORG-0412"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Norvia Distribución");
    expect(html).not.toContain("Get started");
  });
  it("renders /people", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/people"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Personas");
    expect(html).not.toContain("Get started");
  });
  it("renders /billing", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/billing"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Facturas y cobros");
    expect(html).not.toContain("Get started");
  });
  it("renders /audit", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/audit"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Auditoría");
    expect(html).not.toContain("Get started");
  });
  it("renders /team", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/team"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Equipo de Estiba");
    expect(html).toContain("Irene Campos");
  });
  it("renders /settings", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/settings"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Ajustes de la plataforma");
    expect(html).toContain("Catálogo de planes comerciales");
  });
  it("renders /organizations/ORG-0412/support/new", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/organizations/ORG-0412/support/new"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Entrar como soporte");
    expect(html).not.toContain("Get started");
  });
  it("renders /support-preview", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/support-preview"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Solo lectura");
    expect(html).not.toContain("Get started");
  });
});
