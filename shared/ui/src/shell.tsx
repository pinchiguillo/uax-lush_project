import { Select } from "./select";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { NavLink, Link, useLocation, useNavigate } from "react-router-dom";
import { Logo, useBrand } from "./branding";
import { Icon } from "./icons";
import type { IconName } from "./icons";
import { Avatar, Badge, Modal, SearchInput, WarehouseBadge } from "./components";
import { ThemeSelect } from "./theme";
export type NavigationItem = {
  label: string;
  to: string;
  icon: IconName;
  count?: number;
  section?: string;
};
export type ShellUser = {
  name: string;
  email: string;
  role: string;
  shortRole: string;
};
export type ShellOrganization = {
  id: string;
  name: string;
  initials?: string;
  role: string;
  warehouses: string[];
  demoAvailable?: boolean;
  available?: boolean;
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
  { label: "Equipo", to: "/team", icon: "people" },
  { label: "Ajustes de la plataforma", to: "/settings", icon: "settings" },
];
export function Shell({
  children,
  backoffice = false,
  organizationName,
  warehouseCodes,
  user,
  organizations,
  onSelectOrganization,
  onLogout,
}: {
  children: ReactNode;
  backoffice?: boolean;
  organizationName: string;
  warehouseCodes: string[];
  user: ShellUser;
  organizations: ShellOrganization[];
  onSelectOrganization?: (org: ShellOrganization) => void;
  onLogout: () => void;
}) {
  const brand = useBrand();
  const activeUser = user;
  const [menu, setMenu] = useState(false),
    [search, setSearch] = useState(false),
    [orgModal, setOrgModal] = useState(false),
    [orgNotice, setOrgNotice] = useState(""),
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
          label: "Cambiar de organización",
          to: "/organizations",
          icon: "organization",
          keywords: "organizaciones empresas workspace cambiar",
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
            <Link
              className="organization-switch"
              to="/organizations"
              onClick={(e) => {
                e.preventDefault();
                setOrgNotice("");
                setOrgModal(true);
              }}
            >
              <Avatar name={organizationName} />
              <span className="context-name">{organizationName}</span>
              <Icon name="down" size={14} />
            </Link>
            <span className="muted">/</span>
            <Select label="Almacén" value={new URLSearchParams(location.search).get("warehouse") || "all"}
              options={[{ value: "all", label: "Todos los almacenes" }, ...warehouseCodes.map((code) => ({ value: code, label: code }))]}
              onChange={(value) => {
                const params = new URLSearchParams(location.search);
                params.set("warehouse", value);
                params.delete("location");
                navigate({ pathname: location.pathname, search: params.toString() });
              }} />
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
          <div className="user-menu" ref={userMenuRef}>
            <button
              type="button"
              className="user-menu-trigger"
              onClick={() => setUserMenuOpen((v) => !v)}
              aria-expanded={userMenuOpen}
              aria-haspopup="menu"
              aria-label={`Menú de usuario (${activeUser.name})`}
            >
              <Avatar name={activeUser.name} />
              <span className="user-name">
                {activeUser.name}
                <small>{activeUser.shortRole}</small>
              </span>
              <Icon name="down" size={14} className="user-menu-caret" />
            </button>
            {userMenuOpen && (
              <div className="user-dropdown" role="menu">
                <div className="user-dropdown-header">
                  <p className="user-display-name">{activeUser.name}</p>
                  <p className="user-email">{activeUser.email}</p>
                  <span className="user-role-badge">{activeUser.role}</span>
                </div>
                <div className="user-dropdown-divider" />
                <section className="user-dropdown-pref" aria-label="Preferencias">
                  <h3 className="muted text-xs">Preferencias</h3>
                  <span className="text-xs">Apariencia</span>
                  <ThemeSelect />
                </section>
                <div className="user-dropdown-divider" />
                {!backoffice ? (
                  <>
                    <button
                      type="button"
                      role="menuitem"
                      className="user-dropdown-item"
                      onClick={() => {
                        setUserMenuOpen(false);
                        setOrgNotice("");
                        setOrgModal(true);
                      }}
                    >
                      <Icon name="organization" />
                      <span>Cambiar de organización</span>
                    </button>
                    <div className="user-dropdown-divider" />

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
                <button type="button" role="menuitem" className="user-dropdown-item danger"
                  onClick={() => { setUserMenuOpen(false); onLogout(); }}>
                  <Icon name="logout" /><span>Cerrar sesión</span>
                </button>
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

      </aside>
      <main id="main" className="main-content" inert={menu || undefined}>
        {children}
      </main>
      {search && (
        <Modal title="Ir a una página" onClose={() => setSearch(false)}>
          <SearchInput
            autoFocus
            value={query}
            onChange={setQuery}
            placeholder="Buscar en la navegación"
          />
          <div className="search-palette-list">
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
                  <span>{n.label}</span>
                  <Icon name="arrow" />
                </Link>
              ))}
          </div>
        </Modal>
      )}
      {orgModal && (
        <Modal
          title="Cambiar de organización"
          onClose={() => setOrgModal(false)}
        >
          <p className="muted mb-4">
            Selecciona la organización con la que vas a trabajar.
          </p>
          {orgNotice && <p className="alert mb-4">{orgNotice}</p>}
          <div>
            {organizations.map((org) => {
              const isCurrent = org.name === organizationName;
              return (
                <button
                  key={org.id}
                  type="button"
                  className={`org-card org-card-button ${isCurrent ? "active" : ""}`}
                  onClick={() => {
                    if (
                      org.demoAvailable === false ||
                      org.available === false
                    ) {
                      setOrgNotice(
                        `${org.name} no tiene datos de demostración cargados en esta vista previa.`,
                      );
                      return;
                    }
                    onSelectOrganization?.(org);
                    setOrgModal(false);
                  }}
                >
                  <Avatar name={org.name} />
                  <div>
                    <h3>{org.name}</h3>
                    <p className="muted text-sm mt-1">{org.role}</p>
                    <div className="flex flex-wrap gap-2 mt-3">
                      {org.warehouses.map((c, index) => (
                        <WarehouseBadge key={c} code={c} colorIndex={index + 1} />
                      ))}
                    </div>
                  </div>
                  {org.demoAvailable !== false && org.available !== false ? (
                    isCurrent ? (
                      <Badge tone="primary">Activa</Badge>
                    ) : (
                      <Icon name="arrow" />
                    )
                  ) : (
                    <Badge>Sin datos de demo</Badge>
                  )}
                </button>
              );
            })}
          </div>
          <div className="flex justify-between items-center mt-4 pt-3 border-t border-line">
            <Link
              className="text-link"
              to="/organizations"
              onClick={() => setOrgModal(false)}
            >
              Ver vista completa de organizaciones
            </Link>
            <button
              type="button"
              className="btn btn-default"
              onClick={() => setOrgModal(false)}
            >
              Cerrar
            </button>
          </div>
        </Modal>
      )}
    </div>
  );
}
