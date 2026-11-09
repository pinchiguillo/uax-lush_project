import type { OrganizationNote } from "../../types";
import { organizationIds } from "./ids";

export const organizationNotes: Record<string, OrganizationNote[]> = {
  [organizationIds["ORG-0412"]]: [
    {
      author: "Sara Llorente",
      date: "2 oct",
      pinned: true,
      text: "Lucía prefiere que la avisemos por correo antes de entrar en su cuenta, salvo urgencias.",
    },
    {
      author: "Sara Llorente",
      date: "14 oct",
      text: "Preguntan por la integración con su ERP. Les he dicho que aún no hay fecha: no prometer nada.",
    },
  ],
};
