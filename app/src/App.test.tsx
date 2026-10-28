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
  it("renders /map", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/map"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Mapa del almacén");
    expect(html).not.toContain("Get started");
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
});
