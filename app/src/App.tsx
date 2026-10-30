import { useWarehouse } from "./consumers/warehouse";
import { Routes, Route, useLocation, Link } from "react-router-dom";
import { Shell, PageHeader, Empty, Panel } from "@estiba/ui";
import { Access, OrganizationChooser } from "./pages/Access";
import { appRoutes, authPaths } from "./routes";

export default function App() {
  const { settings, warehouses } = useWarehouse();
  const { pathname } = useLocation();
  if (authPaths.includes(pathname)) return <Access key={pathname} />;
  if (pathname === "/organizations") return <OrganizationChooser />;
  return (
    <Shell
      organizationName={settings.name}
      warehouseCodes={warehouses.map((w) => w.code)}
    >
      <Routes>
        {appRoutes.map((route) => (
          <Route key={route.path} path={route.path} element={route.element} />
        ))}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
    </Shell>
  );
}

function NotFoundPage() {
  return (
    <>
      <PageHeader title="Página no encontrada" />
      <Panel title="Ruta desconocida">
        <Empty
          title="Esta página no existe"
          detail="Comprueba la dirección o selecciona una sección en el menú lateral."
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
