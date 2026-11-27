import { Suspense, useCallback, useEffect, useState } from "react";
import { BrandProvider, ThemeProvider } from "./ui";
import { useWarehouse } from "./consumers/warehouse";
import { sessionConsumer, useSession } from "./consumers/sessions";
import { Routes, Route, Link } from "react-router-dom";
import { Shell, PageHeader, Empty, Panel } from "./ui";
import { appRoutes } from "./routes";
import { OrganizationChooserPage } from "./routes/lazyPages";

export default function App() {
  const { brand } = useSession();
  return <BrandProvider brand={brand}><ThemeProvider><AppContent /></ThemeProvider></BrandProvider>;
}

function AppContent() {
  const { warehouses } = useWarehouse();
  const { user, organizations, activeOrgId, loaded } = useSession();
  // La sesión se carga en el navegador: el render en servidor y los tests no hacen red.
  const [loadError, setLoadError] = useState("");
  const loadSession = useCallback(() => {
    sessionConsumer.load().catch((e) => setLoadError(e instanceof Error ? e.message : "No se pudo cargar la sesión."));
  }, []);
  useEffect(loadSession, [loadSession]);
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
        sessionConsumer.logout();
      }}
    >
      {loadError && !loaded ? (
        <SessionLoadError message={loadError} onRetry={loadSession} />
      ) : loaded && organizations.length === 0 ? (
        <Suspense fallback={null}><OrganizationChooserPage /></Suspense>
      ) : (
      <Routes>
        {appRoutes.map((route) => (
          <Route key={route.path} path={route.path} element={route.element} />
        ))}
        <Route path="*" element={<NotFoundPage />} />
      </Routes>
      )}
    </Shell>
  );
}

export function SessionLoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <div role="alert" className="alert">
      <p>{message}</p>
      <button type="button" className="btn" onClick={onRetry}>Reintentar</button>
    </div>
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
