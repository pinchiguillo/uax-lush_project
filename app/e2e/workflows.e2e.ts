import { test, expect } from "@playwright/test";
const office = "http://127.0.0.1:5191";
test("theme survives reload and follows the system only in system mode", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Menú de usuario/ }).click();
  await page.getByLabel("Tema de la aplicación").selectOption("dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: /Menú de usuario/ }).click();
  await page.getByLabel("Tema de la aplicación").selectOption("system");
  await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
});
test("inventory search opens the matching detail", async ({ page }) => {
  await page.goto("/inventory?warehouse=MAD-01");
  await page.getByLabel("Buscar artículo o SKU").fill("FS-500-TR");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.getByRole("button", { name: /Film estirable/ }).click();
  await expect(
    page
      .getByRole("complementary", { name: "Detalle de artículo" })
      .getByText(/FS-500-TR · EAN/),
  ).toBeVisible();
  await page.getByLabel("Buscar artículo o SKU").fill("does-not-exist");
  await expect(page.getByText("No hay resultados")).toBeVisible();
});
test("transfer blocks over-allocation and restores a corrected local draft", async ({
  page,
}) => {
  await page.goto("/transfers/new");
  await page.getByRole("button", { name: "Continuar a artículos" }).click();
  await expect(
    page.getByRole("button", { name: "Continuar a transporte" }),
  ).toBeDisabled();
  await page.getByLabel("Cantidad de ET-100-150").fill("75");
  await expect(
    page.getByRole("button", { name: "Continuar a transporte" }),
  ).toBeEnabled();
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await page.reload();
  await page.getByRole("button", { name: "Recuperar borrador" }).click();
  await expect(page.getByLabel("Cantidad de ET-100-150")).toHaveValue("75");
});
test("organization filtering and detail navigation", async ({ page }) => {
  await page.goto(`${office}/organizations`);
  await page.getByLabel("Buscar organización, código o CIF").fill("Norvia");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page
    .getByRole("link", { name: "Norvia Distribución", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Norvia Distribución", exact: true }),
  ).toBeVisible();
});
test("MFA reset requires a reason and never claims an unconnected operation succeeded", async ({
  page,
}) => {
  await page.goto(`${office}/people`);
  await page
    .getByRole("button", { name: "Restablecer la verificación", exact: true })
    .click();
  const dialog = page.getByRole("dialog");
  await expect(
    dialog.getByRole("button", {
      name: "Restablecer la verificación",
      exact: true,
    }),
  ).toBeDisabled();
  await page.getByLabel("Motivo").fill("SOP-2290: prueba");
  await dialog
    .getByRole("button", { name: "Restablecer la verificación", exact: true })
    .click();
  await expect(page.getByRole("status")).toContainText("No se ha restablecido");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});
test("mobile routes do not overflow and navigation remains available", async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  for (const route of [
    "/",
    "/inventory",
    "/map",
    "/transfers/new",
    "/settings/people",
    "/login",
    "/register",
    `${office}/`,
    `${office}/organizations/ORG-0412`,
    `${office}/billing`,
    `${office}/audit`,
  ]) {
    await page.goto(route);
    await expect(page.locator("h1").first()).toBeVisible();
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
      route,
    ).toBe(true);
  }
  await page.goto("/");
  await page.getByRole("button", { name: "Abrir navegación" }).click();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Inventario", exact: true })
    .click();
  await expect(
    page.getByRole("heading", { name: "Inventario", exact: true }),
  ).toBeVisible();
  await expect(
    page.getByRole("button", { name: "Abrir navegación" }),
  ).toHaveAttribute("aria-expanded", "false");
});

test("navigates to auth from topbar user menu, sidebar and quick search", async ({
  page,
}) => {
  await page.goto("/");

  // 1. Via topbar user menu (only Cambiar de organización and Cerrar sesión when logged in)
  await page.getByRole("button", { name: /Menú de usuario/ }).click();
  await expect(page.getByRole("menu")).toBeVisible();
  await expect(
    page.getByRole("menuitem", { name: "Iniciar sesión" }),
  ).toHaveCount(0);
  await page.getByRole("menuitem", { name: "Cerrar sesión" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await expect(
    page.getByRole("heading", { name: "Hola de nuevo" }),
  ).toBeVisible();

  // Return to demo via "Ver demo"
  await page.getByRole("link", { name: "Ver demo" }).click();
  await expect(page).toHaveURL(/\//);

  // 2. Via sidebar footer
  await page
    .getByRole("link", { name: "Cerrar sesión / Acceso" })
    .first()
    .click();
  await expect(page).toHaveURL(/\/login$/);

  // Return to demo
  await page.getByRole("link", { name: "Ver demo" }).click();

  // 3. Via Quick Search modal (no login/register entries when logged in)
  await page.getByRole("button", { name: "Buscar páginas" }).click();
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.getByPlaceholder("Buscar en la navegación").fill("Organizaciones");
  await page
    .getByRole("dialog")
    .getByRole("link", { name: /Cambiar de organización/ })
    .click();
  await expect(page).toHaveURL(/\/organizations$/);
});
