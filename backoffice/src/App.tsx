import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  Routes,
  Route,
  Link,
  Outlet,
  matchPath,
  useLocation,
  useNavigationType,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { BackofficeShell } from "./components/BackofficeShell";
import { useAppliedTheme, useDocumentTitle } from "./components/helpers";
import { backofficeConsumer, useBackoffice } from "./consumers/backoffice";
import { EsIcon } from "./components/icons";
import { Loading } from "./components/Loading";
import { Needs } from "./components/Needs";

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

function ShellLayout() {
  return (
    <BackofficeShell>
      <Suspense fallback={<Loading />}>
        <Outlet />
      </Suspense>
    </BackofficeShell>
  );
}

/* Lo que necesita cualquier pantalla: sin esto no se pinta el shell. */
const BOOT = ["me", "catalog", "organizations", "invoices"];

/* Un 403 de /me es una cuenta sin rol de staff: no hay shell ni nada que mostrar. */
function NoAccess() {
  const [notice, setNotice] = useState("");
  const signOut = async () => {
    try {
      await backofficeConsumer.signOut();
    } catch (e) {
      setNotice(e instanceof Error ? e.message : "No se ha podido cerrar la sesión.");
    }
  };
  return (
    <main id="main" tabIndex={-1} className="bo-main">
      <div className="es-empty">
        <span className="es-empty__icon">
          <EsIcon name="lock" size="lg" />
        </span>
        <h1 className="es-empty__title">Esta cuenta no tiene acceso al backoffice</h1>
        <p className="es-empty__text body-sm">
          Pide a alguien del equipo que te dé un rol de Estiba y vuelve a entrar.
        </p>
        {import.meta.env.DEV && (
          <p className="es-empty__text body-sm">
            En desarrollo: <code>manage.py grant_staff &lt;correo&gt; admin</code>.
          </p>
        )}
        <button className="es-btn es-btn--sm" type="button" onClick={signOut}>
          Cerrar sesión
        </button>
        {notice && <p role="alert" className="es-hint es-hint--error">{notice}</p>}
      </div>
    </main>
  );
}

function Gate({ children }: { children: ReactNode }) {
  const { status } = useBackoffice();
  if (status.me?.error?.status === 403) return <NoAccess />;
  return <Needs on={BOOT}>{children}</Needs>;
}

/* La ficha y preparar soporte piden los datos de la organización; si el id no está en la lista,
   la propia pantalla dice que no existe sin pedir nada. */
function OrganizationNeeds({ children }: { children: ReactNode }) {
  const { id = "" } = useParams();
  const { organizations } = useBackoffice();
  return organizations.some((o) => o.id === id) ? (
    // Su pestaña de Personas lee la lista de personas.
    <Needs on={[`org:${id}`, "people"]}>{children}</Needs>
  ) : (
    <>{children}</>
  );
}

/* La sesión de soporte va en la URL (?session=uuid); sin ella la pantalla dice que no hay sesión. */
function SupportNeeds({ children }: { children: ReactNode }) {
  const [params] = useSearchParams();
  const id = params.get("session");
  return id ? <Needs on={[`support:${id}`]}>{children}</Needs> : <>{children}</>;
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
      <Gate>
        <Routes>
          <Route element={<ShellLayout />}>
            <Route
              path="/"
              element={
                <Needs on={["teamActions"]}>
                  <Dashboard />
                </Needs>
              }
            />
            <Route path="/organizations" element={<Organizations />} />
            <Route
              path="/organizations/:id"
              element={
                <OrganizationNeeds>
                  <OrganizationDetail />
                </OrganizationNeeds>
              }
            />
            <Route
              path="/organizations/:id/support/new"
              element={
                <OrganizationNeeds>
                  <SupportSetup />
                </OrganizationNeeds>
              }
            />
            <Route
              path="/people"
              element={
                <Needs on={["people"]}>
                  <People />
                </Needs>
              }
            />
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
                <SupportNeeds>
                  <SupportSession />
                </SupportNeeds>
              </Suspense>
            }
          />
        </Routes>
      </Gate>
    </>
  );
}
