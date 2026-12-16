import type { SupportView } from "../../types/support";
import { organizationIds } from "./ids";

export const SUPPORT_SESSION_ID = "3a9f5c1e-7d42-4b86-a1c0-9e8d7f6b5a41";

/* Sesión abierta en Norvia, con la vista de su administradora. */
export const supportViews: Record<string, SupportView> = {
  [SUPPORT_SESSION_ID]: {
    session: {
      id: SUPPORT_SESSION_ID,
      orgId: organizationIds["ORG-0412"],
      personId: "00000000-0000-4000-8000-000000000000",
      person: "Lucía Martín",
      minutes: 30,
      startedAt: "2026-10-26T12:08:00Z",
      endsAt: "2026-10-26T12:38:00Z",
      active: true,
      reason: "SOP-2291: no le aparece el traspaso TR-0418 en MAD-01",
    },
    client: {
      role: "Administración",
      warehouses: [
        { code: "MAD-01", tone: 1, name: "Coslada", city: "Madrid", role: "Administración", occupancy: 86, warningPct: 85 },
        { code: "BCN-02", tone: 2, name: "Zona Franca", city: "Barcelona", role: "Administración", occupancy: 71, warningPct: 85 },
      ],
      alerts: { open: 5, critical: 1 },
      activity: [
        { who: "", text: ["inventory.adjusted", " en ", { warehouse: "MAD-01", tone: 1 }], meta: "Hace 1 h" },
        { who: "", text: ["transfer.received", " en ", { warehouse: "BCN-02", tone: 2 }], meta: "Hace 2 h" },
      ],
    },
  },
};
