import type { Preferences } from "../../types";

export const defaultPreferences: Preferences = {
  theme: "light",
  search: { organizations: true, people: true, invoices: true },
};
