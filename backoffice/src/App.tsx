import { Routes, Route, Link } from "react-router-dom";
import { Shell, PageHeader, Panel, Empty } from "@estiba/ui";
import { Dashboard } from "./pages/Dashboard";
import { Organizations, OrganizationDetail } from "./pages/Organizations";
import {
  Billing,
  Audit,
  People,
  SupportSetup,
  SupportPreview,
} from "./pages/Operations";
import { Team } from "./pages/Team";
import { Settings } from "./pages/Settings";

export default function App() {
  return (
    <Shell backoffice>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/organizations" element={<Organizations />} />
        <Route path="/organizations/:id" element={<OrganizationDetail />} />
        <Route
          path="/organizations/:id/support/new"
          element={<SupportSetup />}
        />
        <Route path="/people" element={<People />} />
        <Route path="/billing" element={<Billing />} />
        <Route path="/audit" element={<Audit />} />
        <Route path="/team" element={<Team />} />
        <Route path="/settings" element={<Settings />} />
        <Route path="/support-preview" element={<SupportPreview />} />
        <Route path="*" element={<NotFound />} />
      </Routes>
    </Shell>
  );
}

function NotFound() {
  return (
    <>
      <PageHeader title="Página no encontrada" />
      <Panel title="Ruta desconocida">
        <Empty
          title="Esta página no existe"
          detail="Comprueba la dirección o selecciona una sección en el menú lateral."
        />
        <Link className="panel-footer" to="/">
          Volver a Inicio
        </Link>
      </Panel>
    </>
  );
}
