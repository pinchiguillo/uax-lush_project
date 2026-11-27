import { initialSessionState } from "./fixtures/session";

// El código de producción arranca vacío: los tests parten de la semilla. La sesión se lee de
// localStorage al cargar el módulo, así que se simula antes de importarlo.
const sessionKey = "estiba-session-v1";
Object.assign(globalThis, {
  localStorage: {
    getItem: (key: string) => (key === sessionKey ? JSON.stringify(initialSessionState()) : null),
    setItem: () => {},
    removeItem: () => {},
  },
});
await import("../src/consumers/sessions");
const { seedState } = await import("./fixtures/state");
const { warehouseConsumer } = await import("../src/consumers/warehouse");
await warehouseConsumer.mutate((draft) => Object.assign(draft, seedState()));
