import type { AuthState } from "../../types";

export const initialAuthState = (): AuthState => ({
  authenticated: true,
  organizationPermissions: {
    norvia: { manageGeneralSettings: true, readOnlySupport: false },
    agroval: { manageGeneralSettings: false, readOnlySupport: false },
    ferran: { manageGeneralSettings: false, readOnlySupport: false },
  },
  brand: { name: "Estiba" },
  security: { passwordMinLength: 8, mfaDigits: 6, linkExpiryMinutes: 30 },
  user: {
    firstName: "Lucía",
    lastName: "Martín",
    name: "Lucía Martín",
    email: "lucia.martin@example.com",
    role: "Responsable de almacén",
    shortRole: "Almacén",
  },
  activeOrgId: "norvia",
  organizations: [
    {
      id: "norvia",
      initials: "ND",
      name: "Norvia Distribución",
      role: "Administradora, 4 almacenes",
      warehouses: ["MAD-01", "BCN-02", "VLC-03", "SVQ-04"],
      available: true,
    },
    {
      id: "agroval",
      initials: "AC",
      name: "Agroval Cooperativa",
      role: "Responsable de almacén, 2 almacenes",
      warehouses: ["LOG-01", "HSC-02"],
      available: false,
    },
    {
      id: "ferran",
      initials: "TF",
      name: "Transportes Ferrán",
      role: "Solo consulta, 1 almacén",
      warehouses: ["ZAZ-01"],
      available: false,
    },
  ],
});

