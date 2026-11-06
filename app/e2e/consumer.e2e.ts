import { test, expect } from "@playwright/test";

test("creates inventory, persists adjustment and exposes its audit movement", async ({
  page,
}) => {
  await page.goto("/inventory?warehouse=MAD-01");
  await page.getByRole("button", { name: "Nuevo artículo" }).click();
  const modal = page.getByRole("dialog");
  await modal.getByLabel("SKU", { exact: true }).fill("E2E-CARTON");
  await modal
    .getByLabel("Nombre", { exact: true })
    .fill("Cartón térmico de prueba");
  await modal.getByLabel("Categoría", { exact: true }).fill("Embalaje");
  await modal.getByLabel("Ubicación", { exact: true }).fill("03-12-C");
  await modal.getByLabel("Disponible", { exact: true }).fill("10");
  await modal.getByLabel("Mínimo", { exact: true }).fill("2");
  await modal.getByLabel("Coste unitario (€)").fill("3");
  await modal.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(modal).toHaveCount(0);
  await page.getByLabel("Buscar artículo o SKU").fill("carton termico");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await page.locator("tbody tr").first().click();
  await page.getByRole("button", { name: "Ajustar stock" }).click();
  await modal
    .getByLabel("Variación de unidades (positiva o negativa)")
    .fill("-3");
  await modal.getByLabel("Motivo").fill("Prueba de ajuste");
  await modal.getByRole("button", { name: "Guardar", exact: true }).click();
  await expect(modal).toHaveCount(0);
  await page.reload();
  await page.getByLabel("Buscar artículo o SKU").fill("E2E-CARTON");
  await expect(page.locator("tbody tr").locator("td").nth(2)).toContainText(
    "7",
  );
  await page.goto("/movements?warehouse=MAD-01");
  await page
    .getByLabel("Buscar por código, SKU, operario o documento")
    .fill("E2E-CARTON");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toContainText("-3");
});

test("receipt confirmation updates stock once and survives reload", async ({
  page,
}) => {
  await page.goto("/receipts?warehouse=MAD-01");
  await page.getByRole("button", { name: /RC-2291/ }).click();
  await page
    .getByRole("button", { name: "Confirmar entrada", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("Cambios guardados");
  await page.getByRole("button", { name: "Entendido" }).click();
  await expect(
    page.getByRole("button", { name: "Confirmar entrada" }),
  ).toBeDisabled();
  await page.reload();
  await expect(
    page.getByRole("button", { name: "Confirmar entrada" }),
  ).toBeDisabled();
  await page.goto("/inventory?warehouse=MAD-01");
  await page.getByLabel("Buscar artículo o SKU").fill("FS-500-TR");
  await expect(page.locator("tbody tr").locator("td").nth(2)).toContainText(
    "120",
  );
});

test("movement table fits desktop and mobile without its own scrollbar", async ({
  page,
}) => {
  for (const width of [1440, 1024, 390]) {
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/movements");
    await expect(
      page.getByRole("heading", { name: "Movimientos", exact: true }),
    ).toBeVisible();
    expect(
      await page
        .locator(".movements-layout .table-scroll")
        .evaluate((el) => el.scrollWidth <= el.clientWidth + 1),
    ).toBe(true);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth + 1,
      ),
    ).toBe(true);
  }
});

test("lot reservation and blocking persist across pages", async ({ page }) => {
  await page.goto("/lots?warehouse=VLC-03");
  await page.locator("tbody tr").first().click();
  await page.getByRole("button", { name: "Asignar a picking hoy" }).click();
  await expect(page.getByRole("dialog")).toContainText("Cambios guardados");
  await page.getByRole("button", { name: "Entendido" }).click();
  await page
    .getByRole("button", { name: "Bloquear lote", exact: true })
    .click();
  await expect(page.getByRole("dialog")).toContainText("Cambios guardados");
  await page.reload();
  await page.locator("tbody tr").first().click();
  await expect(
    page.getByRole("button", { name: "Gestionar retirada" }),
  ).toBeVisible();
  await page.goto("/inventory?warehouse=VLC-03");
  await page.getByLabel("Buscar artículo o SKU").fill("CJ-6040-DC");
  await expect(page.locator("tbody tr")).toHaveCount(1);
  await expect(page.locator("tbody tr")).toContainText("Bloqueado");
});

test("new count applies the counted difference only after approval", async ({
  page,
}) => {
  await page.goto("/counts?warehouse=MAD-01");
  await page.getByRole("button", { name: "Nuevo recuento" }).click();
  const dialog = page.getByRole("dialog");
  await dialog
    .getByRole("combobox", { name: "SKU", exact: true })
    .selectOption("CJ-6040-DC");
  await dialog.getByLabel("Unidades contadas").fill("130");
  await dialog.getByRole("button", { name: "Guardar", exact: true }).click();
  await page.locator("tbody tr").first().getByRole("button").click();
  await page.getByRole("button", { name: "Aprobar y ajustar stock" }).click();
  await expect(dialog).toContainText("Cambios guardados");
  await page.getByRole("button", { name: "Entendido" }).click();
  await expect(
    page.getByRole("button", { name: "Aprobar y ajustar stock" }),
  ).toBeDisabled();
  await page.goto("/inventory?warehouse=MAD-01");
  await page.getByLabel("Buscar artículo o SKU").fill("CJ-6040-DC");
  await expect(page.locator("tbody tr").locator("td").nth(2)).toContainText(
    "130",
  );
});

test("visual review captures the dashboard and responsive movements", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.locator("h1").first()).toBeVisible();
  await page.screenshot({
    path: "/tmp/lush-review/dashboard.png",
    fullPage: true,
  });
  await page.goto("/inventory");
  await expect(page.locator("h1").first()).toBeVisible();
  await page.screenshot({
    path: "/tmp/lush-review/inventory.png",
    fullPage: true,
  });
  await page.goto("/reports");
  await expect(page.locator("h1").first()).toBeVisible();
  await page.screenshot({
    path: "/tmp/lush-review/reports.png",
    fullPage: true,
  });
  await page.goto("/movements");
  await expect(page.locator("h1").first()).toBeVisible();
  await page.screenshot({
    path: "/tmp/lush-review/movements.png",
    fullPage: true,
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({
    path: "/tmp/lush-review/movements-mobile.png",
    fullPage: false,
  });
  await page.goto("/inventory");
  await expect(page.locator("h1").first()).toBeVisible();
  await page.screenshot({
    path: "/tmp/lush-review/inventory-mobile.png",
    fullPage: false,
  });
  await page.goto("/reports");
  await expect(page.locator("h1").first()).toBeVisible();
  await page.screenshot({
    path: "/tmp/lush-review/reports-mobile.png",
    fullPage: false,
  });
});

test("transfer reserves, dispatches and receives stock without duplicating it", async ({
  page,
}) => {
  await page.goto("/transfers/new?warehouse=BCN-02");
  await page.getByRole("button", { name: "Continuar a artículos" }).click();
  for (const sku of ["FS-500-TR", "ET-100-150", "CJ-4030-SC"]) {
    await page
      .getByRole("button", { name: `Quitar ${sku}`, exact: true })
      .click();

  }
  await page.getByLabel("Cantidad de CJ-6040-DC").fill("10");
  await expect(page.locator(".transfer-steps").getByRole("button", { name: /Revisión/ })).toBeDisabled();
  await page.getByRole("button", { name: "Continuar a transporte" }).click();
  await page.getByRole("button", { name: "Continuar a revisión" }).click();
  await page
    .getByRole("button", { name: "Confirmar y crear traspaso" })
    .click();
  await expect(page.getByRole("status").filter({ hasText: "Cambios guardados" })).toBeVisible();
  const row = page.locator("tbody tr").first();
  await row.getByRole("button", { name: "Confirmar recogida", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(row.getByRole("button", { name: "Confirmar recepción", exact: true })).toBeVisible();
  await row.getByRole("button", { name: "Confirmar recepción", exact: true }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Confirmar", exact: true }).click();
  await expect(row).toContainText("Recibido");
  await page.goto("/inventory?warehouse=MAD-01");
  await page.getByLabel("Buscar artículo o SKU").fill("CJ-6040-DC");
  await expect(page.locator("tbody tr").locator("td").nth(2)).toContainText(
    "150",
  );
  await page.goto("/inventory?warehouse=BCN-02");
  await page.getByLabel("Buscar artículo o SKU").fill("CJ-6040-DC");
  await expect(page.locator("tbody tr").locator("td").nth(2)).toContainText(
    "1230",
  );
});
