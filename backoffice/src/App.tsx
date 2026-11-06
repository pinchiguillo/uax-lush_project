import { backofficeConsumer, useBackoffice } from "./consumers/backoffice";
import { BrandProvider, ThemeProvider } from "@estiba/ui";
import { lazy, Suspense } from "react";
import { Routes, Route, Link } from "react-router-dom";
import { Shell, PageHeader, Panel, Empty, Button } from "@estiba/ui";

const loaders = {
  Dashboard: () =>
    import("./pages/Dashboard").then((m) => ({ default: m.Dashboard })),
  Organizations: () =>
    import("./pages/Organizations").then((m) => ({ default: m.Organizations })),
  OrganizationDetail: () =>
    import("./pages/Organizations").then((m) => ({
      default: m.OrganizationDetail,
    })),
  Billing: () =>
    import("./pages/Operations").then((m) => ({ default: m.Billing })),
  Audit: () => import("./pages/Operations").then((m) => ({ default: m.Audit })),
  People: () =>
    import("./pages/Operations").then((m) => ({ default: m.People })),
  SupportSetup: () =>
    import("./pages/Operations").then((m) => ({ default: m.SupportSetup })),
  SupportPreview: () =>
    import("./pages/Operations").then((m) => ({ default: m.SupportPreview })),
  Team: () => import("./pages/Team").then((m) => ({ default: m.Team })),
  Settings: () =>
    import("./pages/Settings").then((m) => ({ default: m.Settings })),
};

const Dashboard = lazy(loaders.Dashboard);
const Organizations = lazy(loaders.Organizations);
const OrganizationDetail = lazy(loaders.OrganizationDetail);
const Billing = lazy(loaders.Billing);
const Audit = lazy(loaders.Audit);
const People = lazy(loaders.People);
const SupportSetup = lazy(loaders.SupportSetup);
const SupportPreview = lazy(loaders.SupportPreview);
const Team = lazy(loaders.Team);
const Settings = lazy(loaders.Settings);

export default function App() {
  const { brand } = useBackoffice();
  return <BrandProvider brand={brand}><ThemeProvider><AppContent /></ThemeProvider></BrandProvider>;
}

function AppContent() {
  const { session, authenticated } = useBackoffice();
  if (!authenticated) return <main className="auth-main"><Panel title="Sesión cerrada">
    <div className="p-6"><p className="muted mb-4">Has cerrado la sesión del backoffice.</p>
    <Button variant="primary" onClick={() => void backofficeConsumer.login()}>Iniciar sesión de demostración</Button></div>
  </Panel></main>;
  return (
    <Shell backoffice {...session} onLogout={() => void backofficeConsumer.logout()}>
      <Suspense
        fallback={
          <div className="panel p-6 muted text-sm" role="status">
            Cargando vista…
          </div>
        }
      >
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
      </Suspense>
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
