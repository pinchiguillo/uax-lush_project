import { lazy, Suspense, useEffect, useRef, useState } from "react";
import {
  Routes,
  Route,
  Link,
  Outlet,
  matchPath,
  useLocation,
  useNavigationType,
} from "react-router-dom";
import { BackofficeShell } from "./components/BackofficeShell";
import { useAppliedTheme, useDocumentTitle } from "./components/helpers";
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

/**
 * Tras cada cambio de ruta mueve el foco al h1 de la vista nueva (o a su main),
 * para que el lector de pantalla anuncie el cambio y el teclado empiece en el contenido.
 * Las vistas son lazy: espera con rAF a que exista el destino (máx. ~2 s).
 */
function FocusOnNavigate() {
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    if (first.current) {
      first.current = false;
      return;
    }
    let frame = 0;
    let tries = 0;
    const seek = () => {
      const target =
        document.querySelector<HTMLElement>("main h1") ??
        document.querySelector<HTMLElement>("main#main:not([data-loading])");
      if (target) {
        target.tabIndex = -1;
        target.focus({ preventScroll: true });
      } else if (tries++ < 120) {
        frame = requestAnimationFrame(seek);
      }
    };
    frame = requestAnimationFrame(seek);
    return () => cancelAnimationFrame(frame);
  }, [pathname]);
  return null;
}

const ROUTE_TITLES: [pattern: string, title: string][] = [
  ["/organizations/:id/support/new", "Preparar soporte"],
  ["/organizations/:id", ""], // el nombre de la organización se resuelve abajo
  ["/organizations", "Organizaciones"],
  ["/people", "Personas"],
  ["/billing", "Facturas y cobros"],
  ["/audit", "Auditoría"],
  ["/team", "Equipo de Estiba"],
  ["/settings", "Ajustes de la plataforma"],
  ["/support-preview", "Sesión de soporte"],
  ["/", "Inicio"],
];

/** Título del documento según la ruta; en la ficha incluye el nombre de la organización. */
function RouteTitle() {
  const { pathname } = useLocation();
  const { organizations } = useBackoffice();
  const hit = ROUTE_TITLES.map(([pattern, title]) => ({
    title,
    match: matchPath({ path: pattern, end: true }, pathname),
  })).find((r) => r.match);
  const orgName = hit?.match?.params.id
    ? organizations.find((o) => o.id === hit.match?.params.id)?.name
    : undefined;
  useDocumentTitle(
    hit
      ? hit.title
        ? hit.match?.params.id && orgName
          ? `${hit.title} · ${orgName}`
          : hit.title
        : (orgName ?? "Organización")
      : "Página no encontrada",
  );
  return null;
}

/**
 * Fallback de Suspense: mantiene el landmark main y el destino de "Saltar al contenido".
 * La región role=status se monta vacía y se rellena tras un breve retardo, para que
 * los lectores de pantalla la anuncien (una live region insertada con texto no suele
 * anunciarse) y para evitar parpadeos en cargas rápidas.
 */
function Loading() {
  const [text, setText] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setText("Cargando vista…"), 200);
    return () => clearTimeout(t);
  }, []);
  return (
    <main id="main" className="bo-main" tabIndex={-1} data-loading>
      <p role="status">{text}</p>
    </main>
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
    <main id="main" tabIndex={-1} className="bo-main">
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
      <FocusOnNavigate />
      <RouteTitle />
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
