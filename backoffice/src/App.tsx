import { lazy, Suspense, useEffect } from "react";
import {
  Routes,
  Route,
  Link,
  Outlet,
  useLocation,
  useNavigationType,
} from "react-router-dom";
import { BackofficeShell } from "./components/BackofficeShell";
import { useAppliedTheme } from "./components/helpers";
import { useBackoffice } from "./consumers/backoffice";
import { EsIcon } from "./components/icons";

const load = <K extends string>(
  name: K,
  importer: () => Promise<Record<K, React.ComponentType>>,
) => lazy(() => importer().then((m) => ({ default: m[name] })));

const Dashboard = load("Dashboard", () => import("./pages/Dashboard"));
const Organizations = load(
  "Organizations",
  () => import("./pages/Organizations"),
);
const OrganizationDetail = load(
  "OrganizationDetail",
  () => import("./pages/OrganizationDetail"),
);
const SupportSetup = load("SupportSetup", () => import("./pages/SupportSetup"));
const SupportSession = load(
  "SupportSession",
  () => import("./pages/SupportSession"),
);
const People = load("People", () => import("./pages/People"));
const Billing = load("Billing", () => import("./pages/Billing"));
const Audit = load("Audit", () => import("./pages/Audit"));

function ScrollToTop() {
  const { pathname } = useLocation();
  const navigation = useNavigationType();
  useEffect(() => {
    if (navigation !== "POP") window.scrollTo(0, 0);
  }, [pathname, navigation]);
  return null;
}

function Loading() {
  return (
    <div className="bo-main" role="status">
      Cargando vista…
    </div>
  );
}

function ShellLayout() {
  return (
    <BackofficeShell>
      <Suspense fallback={<Loading />}>
        <Outlet />
      </Suspense>
    </BackofficeShell>
  );
}

function Placeholder({ title, text }: { title: string; text: string }) {
  return (
    <main id="main" className="bo-main">
      <div className="es-page-head">
        <div>
          <h1 className="es-page-title">{title}</h1>
        </div>
      </div>
      <div className="es-table-wrap">
        <div className="es-empty">
          <span className="es-empty__icon">
            <EsIcon name="info" size="lg" />
          </span>
          <span className="es-empty__title">{text}</span>
          <Link className="es-btn es-btn--sm" to="/">
            Volver a Inicio
          </Link>
        </div>
      </div>
    </main>
  );
}

export default function App() {
  const { preferences } = useBackoffice();
  useAppliedTheme(preferences.theme);

  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route element={<ShellLayout />}>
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
          <Route
            path="/team"
            element={
              <Placeholder
                title="Equipo de Estiba"
                text="Esta pantalla aún no tiene diseño."
              />
            }
          />
          <Route
            path="/settings"
            element={
              <Placeholder
                title="Ajustes de la plataforma"
                text="Esta pantalla aún no tiene diseño."
              />
            }
          />
          <Route
            path="*"
            element={
              <Placeholder
                title="Página no encontrada"
                text="Esta página no existe."
              />
            }
          />
        </Route>
        <Route
          path="/support-preview"
          element={
            <Suspense fallback={<Loading />}>
              <SupportSession />
            </Suspense>
          }
        />
      </Routes>
    </>
  );
}
