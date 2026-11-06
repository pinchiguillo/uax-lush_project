import { test, expect } from "@playwright/test";
test("theme survives reload and follows the system only in system mode", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("button", { name: /Menú de usuario/ }).click();
  await page.getByRole("button", { name: "Tema de la aplicación" }).click();
  await page.getByRole("option", { name: "Oscuro" }).click();
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: /Menú de usuario/ }).click();
  await page.getByRole("button", { name: "Tema de la aplicación" }).click();
  await page.getByRole("option", { name: "Sistema" }).click();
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
  await page.goto("/transfers/new?warehouse=BCN-02");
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
  await page.getByRole("button", { name: "Continuar a artículos" }).click();
  await expect(page.getByLabel("Cantidad de ET-100-150")).toHaveValue("75");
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

test("quick search opens organization switcher modal", async ({ page }) => {
  await page.goto("/");
  await expect(page.locator(".sidebar").getByText(/Cerrar sesión/)).toHaveCount(0);
  await page.getByRole("button", { name: "Buscar páginas" }).click();
  await page.getByPlaceholder("Buscar en la navegación").fill("Organizaciones");
  await page.getByRole("dialog").getByRole("link", { name: /Cambiar de organización/ }).click();
  await expect(page.getByRole("dialog")).toContainText("Cambiar de organización");
});
