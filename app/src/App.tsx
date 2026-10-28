import { Routes, Route, useLocation, Link } from "react-router-dom";
import { Shell, PageHeader, Empty, Panel } from "@estiba/ui";
import { Dashboard } from "./pages/Dashboard";
import { Inventory } from "./pages/Inventory";
import { Transfer } from "./pages/Transfer";
import { WarehouseMap } from "./pages/Map";
import { Permissions } from "./pages/Permissions";
import { Access, OrganizationChooser } from "./pages/Access";
export default function App() {
  const { pathname } = useLocation();
  if (
    [
      "/login",
      "/register",
      "/forgot-password",
      "/forgot-password/sent",
      "/verify-email",
      "/mfa",
      "/reset-password",
      "/expired-link",
    ].includes(pathname)
  )
    return <Access key={pathname} />;
  if (pathname === "/organizations") return <OrganizationChooser />;
  return (
    <Shell>
      <Routes>
        <Route path="/" element={<Dashboard />} />
        <Route path="/inventory" element={<Inventory />} />
        <Route path="/map" element={<WarehouseMap />} />
        <Route path="/transfers/new" element={<Transfer />} />
        <Route path="/settings/people" element={<Permissions />} />
        <Route path="*" element={<PendingPage />} />
      </Routes>
    </Shell>
  );
}
function PendingPage() {
  const { pathname } = useLocation();
  const titles: Record<string, string> = {
    "/movements": "Movimientos",
    "/lots": "Lotes y caducidad",
    "/receipts": "Recepciones",
    "/shipments": "Expediciones",
    "/counts": "Recuentos",
    "/reports": "Informes",
  };
  return (
    <>
      <PageHeader title={titles[pathname] || "Página no encontrada"} />
      <Panel title="Alcance del diseño">
        <Empty
          title="Esta pantalla no está incluida en la referencia"
          detail="La navegación del diseño la menciona, pero no contiene su vista detallada. Se completará al definir este flujo."
        />
        <div className="p-5 text-center">
          <Link className="text-link" to="/">
            Volver al panel
          </Link>
        </div>
      </Panel>
    </>
  );
}
