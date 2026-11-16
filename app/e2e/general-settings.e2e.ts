import { expect, test } from "@playwright/test";

test("General valida campos, conserva borradores y solicita cambios de identidad", async ({ page }) => {
  await page.goto("/settings/people?tab=general");
  await expect(page.getByLabel("Razón social", { exact: true })).toHaveAttribute("readonly", "");
  await expect(page.getByLabel("NIF de la entidad", { exact: true })).toHaveValue("B86412533");
  await page.getByLabel("Municipio", { exact: true }).fill("Nuevo municipio");
  await page.getByLabel("Código postal", { exact: true }).fill("01001");
  await page.getByRole("button", { name: "Guardar configuración" }).click();
  await expect(page.getByLabel("Provincia", { exact: true })).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByLabel("Municipio", { exact: true })).toHaveValue("Nuevo municipio");
  await page.getByLabel("Provincia", { exact: true }).selectOption("01");
  await page.getByLabel("Correo de facturación", { exact: true }).fill("nuevo@example.com");
  await page.getByRole("button", { name: "Guardar configuración" }).click();
  await expect(page.getByText("Correo vigente:")).toContainText("facturacion@example.com");
  await page.reload();
  await expect(page.getByLabel("Código postal", { exact: true })).toHaveValue("01001");
  await expect(page.getByLabel("Correo de facturación", { exact: true })).toHaveValue("nuevo@example.com");
  await page.getByRole("button", { name: "Solicitar cambio fiscal" }).click();
  await page.getByLabel("NIF de la entidad propuesta").fill("B12345675");
  await page.getByLabel("Motivo de la solicitud").fill("Cambio de titular para revisar");
  await page.getByRole("button", { name: "Registrar solicitud" }).click();
  await expect(page.getByLabel("NIF de la entidad propuesta")).toHaveAttribute("aria-invalid", "true");
  await page.getByLabel("NIF de la entidad propuesta").fill("b-12345674");
  await page.getByRole("button", { name: "Registrar solicitud" }).click();
  await expect(page.getByRole("heading", { name: "Solicitudes pendientes" })).toBeVisible();
  await expect(page.getByLabel("NIF de la entidad", { exact: true })).toHaveValue("B86412533");
  await expect(page.getByRole("button", { name: "Solicitar cambio fiscal" })).toBeDisabled();
});

test("General no expone datos fiscales a un rol sin permiso", async ({ page }) => {
  await page.goto("/settings/people?tab=general");
  await page.evaluate(async () => {
    // Exercise the persisted mock session, not a UI-only disabled state.
    const { sessionConsumer } = await import("/src/consumers/sessions.ts");
    const auth = sessionConsumer.getSnapshot();
    localStorage.setItem("estiba-auth-v2", JSON.stringify({ ...auth, organizationPermissions: {} }));
  });
  await page.reload();
  await expect(page.getByText("Solo Administración de esta organización")).toBeVisible();
  await expect(page.getByLabel("NIF de la entidad", { exact: true })).toHaveCount(0);
});
