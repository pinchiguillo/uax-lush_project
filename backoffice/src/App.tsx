import { Routes, Route, useLocation, Link } from "react-router-dom";
import { Shell, PageHeader, Panel, Empty, useBrand } from "@estiba/ui";
import { Dashboard } from "./pages/Dashboard";
import { Organizations, OrganizationDetail } from "./pages/Organizations";
import {
  Billing,
  Audit,
  People,
  SupportSetup,
  SupportPreview,
} from "./pages/Operations";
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
        <Route path="/support-preview" element={<SupportPreview />} />
        <Route path="*" element={<Pending />} />
      </Routes>
    </Shell>
  );
}
function Pending() {
  const brand = useBrand();
  const { pathname } = useLocation();
  return (
    <>
      <PageHeader
        title={
          pathname === "/team"
            ? `Equipo de ${brand.name}`
            : pathname === "/settings"
              ? "Ajustes de la plataforma"
              : "Página no encontrada"
        }
      />
      <Panel title="Alcance del diseño">
        <Empty
          title="Esta pantalla no está incluida en la referencia"
          detail="El menú contiene este destino, pero los archivos no incluyen su diseño detallado."
        />
        <Link className="panel-footer" to="/">
          Volver a Inicio
        </Link>
      </Panel>
    </>
  );
}
