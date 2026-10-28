import { useEffect, useState } from "react";
import type { ReactNode } from "react";
import { NavLink, Link, useLocation, useNavigate } from "react-router-dom";
import { Logo, useBrand } from "./branding";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Avatar, DemoNotice, Modal, SearchInput } from "./components";
import { ThemeSelect } from "./theme";
export type NavigationItem = {
  label: string;
  to: string;
  icon: IconName;
  count?: number;
  section?: string;
};
export const mainNavigation: NavigationItem[] = [
  { label: "Panel", to: "/", icon: "dashboard" },
  {
    label: "Inventario",
    to: "/inventory",
    icon: "inventory",
    section: "Stock",
  },
  { label: "Movimientos", to: "/movements", icon: "movements" },
  { label: "Lotes y caducidad", to: "/lots", icon: "lots", count: 14 },
  { label: "Mapa del almacén", to: "/map", icon: "map" },
  {
    label: "Recepciones",
    to: "/receipts",
    icon: "receipts",
    count: 11,
    section: "Operaciones",
  },
  { label: "Expediciones", to: "/shipments", icon: "shipments", count: 23 },
  { label: "Traspasos", to: "/transfers/new", icon: "movements", count: 3 },
  { label: "Recuentos", to: "/counts", icon: "counts", count: 2 },
  { label: "Informes", to: "/reports", icon: "reports", section: " " },
  { label: "Configuración", to: "/settings/people", icon: "settings" },
];
export const officeNavigation: NavigationItem[] = [
  { label: "Inicio", to: "/", icon: "dashboard" },
  {
    label: "Organizaciones",
    to: "/organizations",
    icon: "organization",
    section: "Clientes",
  },
  { label: "Personas", to: "/people", icon: "people" },
  {
    label: "Facturas y cobros",
    to: "/billing",
    icon: "billing",
    count: 6,
    section: "Cobros",
  },
  { label: "Auditoría", to: "/audit", icon: "audit", section: "Control" },
  { label: "Equipo de Estiba", to: "/team", icon: "people" },
  { label: "Ajustes de la plataforma", to: "/settings", icon: "settings" },
];
export function Shell({
  children,
  backoffice = false,
}: {
  children: ReactNode;
  backoffice?: boolean;
}) {
  const brand = useBrand();
  const [menu, setMenu] = useState(false),
    [search, setSearch] = useState(false),
    [query, setQuery] = useState("");
  const location = useLocation(),
    navigate = useNavigate();
  const navigation = (backoffice ? officeNavigation : mainNavigation).map(
    (item) =>
      item.to === "/team"
        ? { ...item, label: `Equipo de ${brand.name}` }
        : item,
  );
  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch((s) => !s);
      }
      if (e.key === "Escape") setMenu(false);
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);
  return (
    <div className="app-shell">
      <a className="skip-link" href="#main">
        Saltar al contenido
      </a>
      <header className="topbar">
        <button
          className="icon-button mobile-menu"
          aria-label="Abrir navegación"
          aria-expanded={menu}
          onClick={() => setMenu(!menu)}
        >
          <Icon name="menu" />
        </button>
        <Link to="/" className="logo-slot" aria-label="Inicio">
          <Logo compact />
          {backoffice && <span className="office-label">Backoffice</span>}
        </Link>
        {!backoffice && (
          <div className="context-bar">
            <Link className="organization-switch" to="/organizations">
              <Avatar name="Norvia Distribución" />
              <span className="context-name">Norvia Distribución</span>
              <Icon name="down" size={14} />
            </Link>
            <span className="muted">/</span>
            <label>
              <span className="sr-only">Almacén</span>
              <select
                value={
                  new URLSearchParams(location.search).get("warehouse") ||
                  (location.pathname === "/" ? "all" : "MAD-01")
                }
                onChange={(e) => {
                  const p = new URLSearchParams(location.search);
                  p.set("warehouse", e.target.value);
                  navigate({
                    pathname: location.pathname,
                    search: p.toString(),
                  });
                }}
              >
                <option value="all">Todos los almacenes</option>
                <option>MAD-01</option>
                <option>BCN-02</option>
                <option>VLC-03</option>
                <option>SVQ-04</option>
              </select>
            </label>
          </div>
        )}
        <div className="topbar-right">
          <button
            className="quick-search"
            onClick={() => setSearch(true)}
            aria-label="Buscar páginas"
          >
            <Icon name="search" />
            <span>Buscar…</span>
            <kbd>Ctrl K</kbd>
          </button>
          <ThemeSelect />
          <Avatar name={backoffice ? "Irene Campos" : "Lucía Martín"} />
          {backoffice && (
            <span className="user-name">
              Irene Campos<small>Soporte</small>
            </span>
          )}
        </div>
      </header>
      {menu && (
        <button
          className="nav-scrim"
          aria-label="Cerrar navegación"
          onClick={() => setMenu(false)}
        />
      )}
      <aside
        className={`sidebar ${menu ? "is-open" : ""}`}
        aria-label="Navegación principal"
      >
        <nav>
          {navigation.map((item) => (
            <div key={item.to}>
              {item.section && <p className="nav-section">{item.section}</p>}
              <NavLink
                end={item.to === "/"}
                to={item.to}
                onClick={() => setMenu(false)}
                className={({ isActive }) =>
                  `nav-item ${isActive ? "active" : ""}`
                }
              >
                <Icon name={item.icon} />
                <span>{item.label}</span>
                {item.count && <span className="nav-count">{item.count}</span>}
              </NavLink>
            </div>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="status-dot" /> Vista previa con datos de ejemplo
          <small>{brand.name} · Gestión de almacenes</small>
        </div>
      </aside>
      <main id="main" className="main-content" inert={menu || undefined}>
        <DemoNotice />
        {children}
      </main>
      {search && (
        <Modal title="Ir a una página" onClose={() => setSearch(false)}>
          <SearchInput
            value={query}
            onChange={setQuery}
            placeholder="Buscar en la navegación"
          />
          <div className="mt-4">
            {navigation
              .filter((n) =>
                n.label.toLowerCase().includes(query.toLowerCase()),
              )
              .map((n) => (
                <Link
                  key={n.to}
                  to={n.to}
                  className="nav-item"
                  onClick={() => setSearch(false)}
                >
                  <Icon name={n.icon} />
                  {n.label}
                  <Icon name="arrow" />
                </Link>
              ))}
          </div>
        </Modal>
      )}
    </div>
  );
}
