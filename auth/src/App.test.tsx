import { renderToString } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import { authConsumer } from "./consumers/auth";

describe("Auth application", () => {
  it("renderiza la pantalla de inicio de sesión (/login)", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/login"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Hola de nuevo");
    expect(html).toContain("Introduce tus datos para entrar");
    expect(html).toContain("Correo electrónico");
    expect(html).toContain("Contraseña");
    expect(html).toContain("Entrar");
    expect(html).toContain("Crear cuenta");
  });

  it("renderiza la pantalla de registro (/register)", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/register"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Crea tu cuenta");
    expect(html).toContain("Correo de trabajo");
    expect(html).toContain("Continuar");
  });

  it("renderiza la recuperación de contraseña (/forgot-password)", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/forgot-password"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Recuperar contraseña");
    expect(html).toContain("Enviar instrucciones");
  });

  it("renderiza la confirmación de instrucciones enviadas (/forgot-password/sent)", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/forgot-password/sent"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Instrucciones enviadas");
    expect(html).toContain("Revisa tu bandeja");
    expect(html).not.toContain("demostración");
    expect(html).toContain("Ya tengo el código");
  });

  it("renderiza la pantalla de verificación de correo (/verify-email)", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/verify-email"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Verificación pendiente");
    expect(html).toContain("Confirma tu correo");
    expect(html).toContain("Si el correo es nuevo, te llegará un código");
    expect(html).toContain("Código de activación");
    expect(html).toContain('href="/login"');
    expect(html).not.toContain("/organizations");
  });

  it("/mfa sin reto no muestra el formulario (redirige a /login)", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/mfa"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).not.toContain("Escribe tu código");
  });

  it("existe la ruta /logout", () => {
    expect(() =>
      renderToString(
        <MemoryRouter initialEntries={["/logout"]}>
          <App />
        </MemoryRouter>,
      ),
    ).not.toThrow();
    expect(renderToString(
      <MemoryRouter initialEntries={["/logout"]}>
        <App />
      </MemoryRouter>,
    )).not.toContain("Hola de nuevo");
  });

  it("renderiza la pantalla de MFA (/mfa) con un reto", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={[{ pathname: "/mfa", state: { challenge: "SOFTWARE_TOKEN_MFA" } }]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Escribe tu código");
    expect(html).toContain("Código de verificación");
    expect(html).toContain("Verificar y continuar");
  });

  it("renderiza la pantalla de restablecimiento de contraseña (/reset-password)", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/reset-password"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Crea una contraseña nueva");
    expect(html).toContain("Nueva contraseña");
    expect(html).toContain("Repite la contraseña");
    expect(html).toContain("Guardar contraseña");
  });

  it("renderiza la pantalla de enlace caducado (/expired-link)", () => {
    const html = renderToString(
      <MemoryRouter initialEntries={["/expired-link"]}>
        <App />
      </MemoryRouter>,
    );
    expect(html).toContain("Enlace caducado");
    expect(html).toContain("Este enlace ya no es válido");
    expect(html).toContain("Solicitar un enlace nuevo");
  });

  it("expone h1, autocompletado y un conmutador de contraseña fuera del label", () => {
    const render = (path: string) =>
      renderToString(
        <MemoryRouter initialEntries={[path]}>
          <App />
        </MemoryRouter>,
      );
    const login = render("/login");
    expect(login).toContain("<h1");
    expect(login).toContain('autoComplete="current-password"');
    expect(login).toContain('aria-pressed="false"');
    expect(login).not.toMatch(/<label[^>]*>(?:(?!<\/label>).)*<button/s);
    expect(render("/register")).toContain('autoComplete="new-password"');
    expect(render("/reset-password").match(/autoComplete="new-password"/g)).toHaveLength(2);
    expect(
      renderToString(
        <MemoryRouter initialEntries={[{ pathname: "/mfa", state: { challenge: "SOFTWARE_TOKEN_MFA" } }]}>
          <App />
        </MemoryRouter>,
      ),
    ).toContain('autoComplete="one-time-code"');
  });

  it("authConsumer arranca sin sesión", () => {
    expect(authConsumer.getSnapshot().authenticated).toBe(false);
  });
});
