import type { MeRaw } from "../../src/consumers/adapters";

// Respuesta de /api/me con la que arrancan los tests: tres organizaciones, administrador en la primera.
export const meFixture = (): MeRaw => {
  const membership = (id: string, name: string, role: string, codes: string[]) => ({
    uuid: `m-${id}`, role, organization: { uuid: id, name, logo_url: null }, warehouses: codes.map((code) => ({ code })),
  });
  return {
    uuid: "u1", username: "lucia", email: "lucia.martin@example.com", first_name: "Lucía", last_name: "Martín",
    last_organization: null,
    memberships: [
      membership("norvia", "Norvia Distribución", "ADMINISTRATOR", ["MAD-01", "BCN-02", "VLC-03", "SVQ-04"]),
      membership("agroval", "Agroval Cooperativa", "MANAGER", ["LOG-01", "HSC-02"]),
      membership("ferran", "Transportes Ferrán", "VIEWER", ["ZAZ-01"]),
    ],
    pending_invitations: [],
  };
};
