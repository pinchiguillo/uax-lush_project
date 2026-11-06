import { afterEach, describe, expect, it } from "vitest";
import { renderToString } from "react-dom/server";
import { MemoryRouter, Route, Routes } from "react-router-dom";
import { backofficeConsumer, selectDashboardMetrics, selectBillingMetrics, selectTeamMetrics } from "./backoffice";
import { Dashboard } from "../pages/Dashboard";
import { Team } from "../pages/Team";
import { People, SupportSetup, SupportPreview } from "../pages/Operations";
import { OrganizationDetail } from "../pages/Organizations";

const initial = structuredClone(backofficeConsumer.getSnapshot());
afterEach(async () => { await backofficeConsumer.mutate((draft) => Object.assign(draft, structuredClone(initial))); });
const render = (element: React.ReactNode) => renderToString(<MemoryRouter>{element}</MemoryRouter>);

describe("backoffice frontend consumer boundary", () => {
  it("derives KPIs from changed records and policies", async () => {
    await backofficeConsumer.mutate((draft) => { draft.organizations = []; draft.invoices = []; draft.staffMembers = []; draft.supportSessions = []; });
    const state = backofficeConsumer.getSnapshot();
    expect(selectDashboardMetrics(state).map((metric) => metric.value)).toEqual(["0", "0", "0", "0"]);
    expect(selectBillingMetrics(state)[0].value).toBe("0");
    expect(selectTeamMetrics(state).map((metric) => metric.value)).toEqual(["0", "0", "0", "0 de 0"]);
    expect(render(<Dashboard />)).not.toContain('120');
    expect(() => render(<Team />)).not.toThrow();
  });

  it("renders empty people and support catalogs", async () => {
    await backofficeConsumer.mutate((draft) => { draft.people = []; draft.supportSessions = []; });
    expect(render(<People />)).toContain("No hay resultados");
    expect(render(<SupportPreview />)).toContain("Sin sesión de soporte disponible");
  });

  it("reads the support preview from the live consumer", async () => {
    await backofficeConsumer.mutate((draft) => {
      draft.supportSessions[0].organizationName = "Otra organización";
      draft.supportSessions[0].person = "Otro usuario";
      draft.supportSessions[0].remainingMinutes = 42;
      draft.supportSessions[0].metrics = [{ label: "KPI actualizado", value: "123", note: "Dato recibido" }];
    });
    const html = render(<SupportPreview />);
    expect(html).toContain("Otra organización");
    expect(html).toContain("Otro usuario");
    expect(html).toContain("KPI actualizado");
    expect(html).not.toContain("2,48 M€");
  });

  it("supports notes, legal details and support people for any organization", async () => {
    const org = initial.organizations.at(-1)!;
    await backofficeConsumer.mutate((draft) => {
      draft.organizationProfiles[org.id] = { legalName: "Razón social nueva", address: "Dirección recibida", contact: { name: "Contacto nuevo", email: "contacto@example.test" } };
      draft.supportPeopleByOrg[org.id] = [{ id: "new", name: "Persona disponible", role: "Consulta" }];
    });
    await backofficeConsumer.addOrganizationNote(org.id, "Nota de otra organización");
    const wrapper = (element: React.ReactNode, path: string) => renderToString(<MemoryRouter initialEntries={[path]}><Routes><Route path="/organizations/:id/*" element={element} /></Routes></MemoryRouter>);
    const detail = wrapper(<OrganizationDetail />, `/organizations/${org.id}`);
    expect(detail).toContain("Razón social nueva");
    expect(detail).toContain("Nota de otra organización");
    expect(wrapper(<SupportSetup />, `/organizations/${org.id}/support/new`)).toContain("Persona disponible");
  });
});
