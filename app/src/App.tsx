import { BrandProvider, ThemeProvider } from "@estiba/ui";
import { useWarehouse } from "./consumers/warehouse";
import { sessionConsumer, useSession } from "./consumers/sessions";
import { Routes, Route, Link } from "react-router-dom";
import { Shell, PageHeader, Empty, Panel } from "@estiba/ui";
import { appRoutes } from "./routes";

export default function App() {
  const { brand } = useSession();
  return <BrandProvider brand={brand}><ThemeProvider><AppContent /></ThemeProvider></BrandProvider>;
}

function AppContent() {
  const { warehouses } = useWarehouse();
  const { user, organizations, activeOrgId } = useSession();
  const activeOrganization = organizations.find((org) => org.id === activeOrgId);
  const activeWarehouseCodes = warehouses
    .filter((w) => w.active !== false)
    .map((w) => w.code);

  return (
    <Shell
      organizationName={activeOrganization?.name ?? ""}
      warehouseCodes={activeWarehouseCodes}
      user={user}
      organizations={organizations}
      onSelectOrganization={(org) => {
        void sessionConsumer.selectOrganization(org.id);
      }}
      onLogout={() => {
        void sessionConsumer.logout();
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
