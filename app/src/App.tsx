import { lazy, Suspense } from "react";
import { useWarehouse } from "./consumers/warehouse";
import { authConsumer, useAuth } from "./consumers/auth";
import { Routes, Route, useLocation, Link } from "react-router-dom";
import { Shell, PageHeader, Empty, Panel } from "@estiba/ui";
import { appRoutes, authPaths } from "./routes";

const Access = lazy(() =>
  import("./pages/Access").then((m) => ({ default: m.Access })),
);
const OrganizationChooser = lazy(() =>
  import("./pages/Access").then((m) => ({ default: m.OrganizationChooser })),
);

export default function App() {
  const { settings, warehouses } = useWarehouse();
  const { user, organizations } = useAuth();
  const { pathname } = useLocation();
  const activeWarehouseCodes = warehouses
    .filter((w) => w.active !== false)
    .map((w) => w.code);

  if (authPaths.includes(pathname))
    return (
      <Suspense
        fallback={
          <div className="p-6 muted text-sm" role="status">
            Cargando acceso…
          </div>
        }
      >
        <Access key={pathname} />
      </Suspense>
    );
  if (pathname === "/organizations")
    return (
      <Suspense
        fallback={
          <div className="p-6 muted text-sm" role="status">
            Cargando organizaciones…
          </div>
        }
      >
        <OrganizationChooser />
      </Suspense>
    );
  return (
    <Shell
      organizationName={settings.name}
      warehouseCodes={activeWarehouseCodes}
      user={user}
      organizations={organizations}
      onSelectOrganization={(org) => {
        void authConsumer.selectOrganization(org.id);
      }}
      onLogout={() => {
        void authConsumer.logout();
      }}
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
