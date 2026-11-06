import { test, expect } from "@playwright/test";

test("search focuses its input; custom preferences and warehouse picker work", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Panel", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Buscar páginas" }).focus();
  await page.keyboard.press("Control+k");
  await expect(page.getByPlaceholder("Buscar en la navegación")).toBeFocused();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Menú de usuario/ }).click();
  await expect(page.getByRole("region", { name: "Preferencias" })).toBeVisible();
  await page.getByRole("button", { name: "Tema de la aplicación" }).click();
  await page.getByRole("option", { name: "Oscuro" }).click();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await page.getByRole("button", { name: "Almacén", exact: true }).click();
  await page.getByRole("option", { name: "BCN-02", exact: true }).click();
  await expect(page).toHaveURL(/warehouse=BCN-02/);
});

test("logout exists only in the user menu and clears both mock sessions", async ({ page }) => {
  for (const origin of ["http://127.0.0.1:5190", "http://127.0.0.1:5191"]) {
    await page.goto(origin);
    await expect(page.locator(".sidebar").getByText(/Cerrar sesión/)).toHaveCount(0);
    await page.getByRole("button", { name: /Menú de usuario/ }).click();
    await page.getByRole("menuitem", { name: "Cerrar sesión" }).click();
    await page.reload();
    await expect(page.getByRole("heading", { name: origin.endsWith("5190") ? "Hola de nuevo" : "Sesión cerrada" })).toBeVisible();
  }
});

for (const [route, key, empty, label] of [
  ["receipts", "receipt", "Ninguna recepción seleccionada", "Buscar recepción, proveedor, albarán o muelle"],
  ["shipments", "shipment", "Ninguna expedición seleccionada", "Buscar pedido, cliente, destino o agencia"],
  ["counts", "count", "Ningún recuento seleccionado", "Buscar por código, pasillo, zona u operario"],
]) {
  test(`${route}: selection is explicit, survives reload and never jumps after filtering`, async ({ page }) => {
    await page.goto(`/${route}`);
    await expect(page.getByText(empty)).toBeVisible();
    await page.locator("tbody tr").first().getByRole("button").click();
    await expect(page).toHaveURL(new RegExp(`${key}=`));
    const url = page.url();
    await page.reload();
    await expect(page.getByText(empty)).toHaveCount(0);
    await page.getByLabel(label).fill("no-matching-record");
    await expect(page.getByText(empty)).toBeVisible();
    expect(page.url()).toBe(url);
  });
}

test("map requests a warehouse and focuses a linked rack at any level", async ({ page }) => {
  await page.goto("/map?warehouse=all");
  await expect(page.getByText("Elige un almacén para ver su mapa")).toBeVisible();
  await expect(page.locator(".floorplan")).toHaveCount(0);
  for (const location of ["03-10-B", "01-02-A", "PK-02-11"]) {
    await page.goto(`/map?warehouse=MAD-01&location=${location}`);
    await expect(page.locator(".floorplan button.selected")).toHaveCount(1);
    await expect(page.locator(".floorplan button.selected")).toBeInViewport();
    await expect(page.locator(".map-detail").getByRole("heading", { name: location, exact: true })).toBeVisible();
  }
  await page.getByRole("button", { name: "Colorear por" }).click();
  await page.getByRole("option", { name: "Rotación ABC" }).click();
  await expect(page.getByRole("button", { name: "Colorear por" })).toContainText("Rotación ABC");
});

test("dashboard whole rows navigate and recent activity opens its movement", async ({ page }) => {
  await page.goto("/");
  const activity = page.locator("a.activity-row").first();
  const target = await activity.getAttribute("href");
  await activity.click();
  expect(page.url()).toContain(target!);
  await expect(page.getByRole("complementary", { name: "Detalle del movimiento" })).toBeVisible();
  await page.goto("/");
  const attention = page.locator("a.attention-row").first();
  const href = await attention.getAttribute("href");
  await attention.click();
  expect(page.url()).toContain(href!);
});

test("transfer confirmation can be cancelled and advances only after confirmation", async ({ page }) => {
  await page.goto("/transfers/new");
  const row = page.locator("tbody tr").filter({ hasText: "TR-0418" });
  await row.getByRole("button", { name: "Confirmar recogida" }).click();
  const dialog = page.getByRole("dialog");
  for (const text of ["Origen", "Destino", "Transportista", "Líneas"]) await expect(dialog.getByText(text, { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(row).toContainText("Sin recoger");
  await row.getByRole("button", { name: "Confirmar recogida" }).click();
  await dialog.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row).toContainText("En tránsito");
  await row.getByRole("button", { name: "Confirmar recepción" }).click();
  await dialog.getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(row).toContainText("Recibido");
});

test("shipment action opens a summary before changing the order", async ({ page }) => {
  await page.goto("/shipments");
  await page.locator("tbody tr").first().click();
  const detail = page.getByRole("complementary", { name: "Detalle de expedición" });
  const action = detail.getByRole("button").first();
  const label = await action.innerText();
  await action.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("heading", { name: label })).toBeVisible();
  await expect(dialog.getByText("Transportista", { exact: true })).toBeVisible();
  await dialog.getByRole("button", { name: "Cancelar" }).click();
  await expect(action).toHaveText(label);
});
