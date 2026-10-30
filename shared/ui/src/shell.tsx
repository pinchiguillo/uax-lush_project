import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { NavLink, Link, useLocation, useNavigate } from "react-router-dom";
import { Logo, useBrand } from "./branding";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Avatar, Modal, SearchInput } from "./components";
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
  { label: "Lotes y caducidad", to: "/lots", icon: "lots" },
  { label: "Mapa del almacén", to: "/map", icon: "map" },
  {
    label: "Recepciones",
    to: "/receipts",
    icon: "receipts",
    section: "Operaciones",
  },
  { label: "Expediciones", to: "/shipments", icon: "shipments" },
  { label: "Traspasos", to: "/transfers/new", icon: "movements" },
  { label: "Recuentos", to: "/counts", icon: "counts" },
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
    section: "Cobros",
  },
  { label: "Auditoría", to: "/audit", icon: "audit", section: "Control" },
  { label: "Equipo de Estiba", to: "/team", icon: "people" },
  { label: "Ajustes de la plataforma", to: "/settings", icon: "settings" },
];
export function Shell({
  children,
  backoffice = false,
  organizationName = "Norvia Distribución",
  warehouseCodes = ["MAD-01", "BCN-02", "VLC-03", "SVQ-04"],
}: {
  children: ReactNode;
  backoffice?: boolean;
  organizationName?: string;
  warehouseCodes?: string[];
}) {
  const brand = useBrand();
  const [menu, setMenu] = useState(false),
    [search, setSearch] = useState(false),
    [query, setQuery] = useState(""),
    [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const location = useLocation(),
    navigate = useNavigate();
  const navigation = (backoffice ? officeNavigation : mainNavigation).map(
    (item) =>
      item.to === "/team"
        ? { ...item, label: `Equipo de ${brand.name}` }
        : item,
  );

  const authSearchItems: {
    label: string;
    to: string;
    icon: IconName;
    keywords: string;
  }[] = backoffice
    ? []
    : [
        {
          label: "Acceso / Iniciar sesión",
          to: "/login",
          icon: "logout",
          keywords: "login acceso entrar auth sesion sign in",
        },
        {
          label: "Crear una cuenta (Registro)",
          to: "/register",
          icon: "plus",
          keywords: "registro crear cuenta register sign up",
        },
        {
          label: "Cambiar de organización",
          to: "/organizations",
          icon: "organization",
          keywords: "organizaciones empresas workspace",
        },
        {
          label: "Recuperar contraseña",
          to: "/forgot-password",
          icon: "lock",
          keywords: "recuperar contraseña password reset clave",
        },
      ];

  const searchableItems = [
    ...navigation.map((n) => ({ ...n, keywords: "" })),
    ...authSearchItems,
  ];

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setSearch((s) => !s);
      }
      if (e.key === "Escape") {
        setMenu(false);
        setUserMenuOpen(false);
      }
    };
    window.addEventListener("keydown", handler);
    return () => window.removeEventListener("keydown", handler);
  }, []);

  useEffect(() => {
    const clickHandler = (e: MouseEvent) => {
      if (
        userMenuRef.current &&
        !userMenuRef.current.contains(e.target as Node)
      ) {
        setUserMenuOpen(false);
      }
    };
    if (userMenuOpen) {
      window.addEventListener("mousedown", clickHandler);
    }
    return () => window.removeEventListener("mousedown", clickHandler);
  }, [userMenuOpen]);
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
              <Avatar name={organizationName} />
              <span className="context-name">{organizationName}</span>
              <Icon name="down" size={14} />
            </Link>
            <span className="muted">/</span>
            <label>
              <span className="sr-only">Almacén</span>
              <select
                value={
                  new URLSearchParams(location.search).get("warehouse") || "all"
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
                {warehouseCodes.map((code) => (
                  <option key={code}>{code}</option>
                ))}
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
          <div className="user-menu" ref={userMenuRef}>
            <button
              type="button"
              className="user-menu-trigger"
              onClick={() => setUserMenuOpen((v) => !v)}
              aria-expanded={userMenuOpen}
              aria-haspopup="menu"
              aria-label={
                backoffice
                  ? "Menú de usuario (Irene Campos)"
                  : "Menú de usuario (Lucía Martín)"
              }
            >
              <Avatar name={backoffice ? "Irene Campos" : "Lucía Martín"} />
              <span className="user-name">
                {backoffice ? "Irene Campos" : "Lucía Martín"}
                <small>{backoffice ? "Soporte" : "Almacén"}</small>
              </span>
              <Icon name="down" size={14} className="user-menu-caret" />
            </button>
            {userMenuOpen && (
              <div className="user-dropdown" role="menu">
                <div className="user-dropdown-header">
                  <p className="user-display-name">
                    {backoffice ? "Irene Campos" : "Lucía Martín"}
                  </p>
                  <p className="user-email">
                    {backoffice
                      ? "soporte@estiba.internal"
                      : "lucia.martin@example.com"}
                  </p>
                  <span className="user-role-badge">
                    {backoffice ? "Soporte Estiba" : "Responsable de almacén"}
                  </span>
                </div>
                <div className="user-dropdown-divider" />
                {!backoffice ? (
                  <>
                    <Link
                      to="/login"
                      role="menuitem"
                      className="user-dropdown-item"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <Icon name="logout" />
                      <span>Iniciar sesión</span>
                    </Link>
                    <Link
                      to="/register"
                      role="menuitem"
                      className="user-dropdown-item"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <Icon name="plus" />
                      <span>Crear una cuenta</span>
                    </Link>
                    <Link
                      to="/organizations"
                      role="menuitem"
                      className="user-dropdown-item"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <Icon name="organization" />
                      <span>Cambiar de organización</span>
                    </Link>
                    <div className="user-dropdown-divider" />
                    <Link
                      to="/login"
                      role="menuitem"
                      className="user-dropdown-item danger"
                      onClick={() => setUserMenuOpen(false)}
                    >
                      <Icon name="logout" />
                      <span>Cerrar sesión</span>
                    </Link>
                  </>
                ) : (
                  <Link
                    to="/settings"
                    role="menuitem"
                    className="user-dropdown-item"
                    onClick={() => setUserMenuOpen(false)}
                  >
                    <Icon name="settings" />
                    <span>Ajustes de la plataforma</span>
                  </Link>
                )}
              </div>
            )}
          </div>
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
                to={
                  !backoffice &&
                  new URLSearchParams(location.search).has("warehouse")
                    ? `${item.to}?warehouse=${new URLSearchParams(location.search).get("warehouse")}`
                    : item.to
                }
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
        {!backoffice && (
          <div className="sidebar-footer">
            <NavLink
              to="/login"
              className={({ isActive }) =>
                `nav-item auth-nav-link ${isActive ? "active" : ""}`
              }
              onClick={() => setMenu(false)}
            >
              <Icon name="logout" />
              <span>Cerrar sesión / Acceso</span>
            </NavLink>
          </div>
        )}
      </aside>
      <main id="main" className="main-content" inert={menu || undefined}>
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
            {searchableItems
              .filter((n) => {
                const q = query.toLowerCase().trim();
                if (!q) return true;
                return (
                  n.label.toLowerCase().includes(q) ||
                  n.keywords.toLowerCase().includes(q)
                );
              })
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
