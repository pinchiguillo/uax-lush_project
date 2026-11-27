import { vi } from "vitest";
import { meFixture } from "./fixtures/session";

// El código de producción arranca sin sesión: los tests parten de la semilla, cargada como si la API
// respondiera a /api/me.
const { api } = await import("../src/consumers/http");
const { sessionConsumer } = await import("../src/consumers/sessions");
const request = vi.spyOn(api, "request").mockResolvedValue(meFixture());
await sessionConsumer.load();
request.mockRestore();
const { seedState } = await import("./fixtures/state");
const { warehouseConsumer } = await import("../src/consumers/warehouse");
await warehouseConsumer.mutate((draft) => Object.assign(draft, seedState()));
