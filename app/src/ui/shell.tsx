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
    [navOpen, setNavOpen] = useState(true),
    [search, setSearch] = useState(false),
    [orgModal, setOrgModal] = useState(false),
    [orgNotice, setOrgNotice] = useState(""),
    [query, setQuery] = useState(""),
    [activeIndex, setActiveIndex] = useState(0),
    [activeSegment, setActiveSegment] = useState<string | null>(null),
    [userMenuOpen, setUserMenuOpen] = useState(false);
  const userMenuRef = useRef<HTMLDivElement>(null);
  const searchListRef = useRef<HTMLDivElement>(null);
  const location = useLocation(),
    navigate = useNavigate();
  const navigation = (backoffice ? officeNavigation : mainNavigation).map(
    (item) =>
      item.to === "/team"
        ? { ...item, label: `Equipo de ${brand.name}` }
        : item,
  );

  const segmentPanelsByTo: Record<
    string,
    (NavigationItem & {
      shortLabel: string;
      keywords: string;
      group?: string;
    })[]
  > = backoffice
    ? {
        "/organizations": [
          {
            label: "Organizaciones · Todas las organizaciones",
            shortLabel: "Todas las organizaciones",
            to: "/organizations",
            icon: "organization",
            group: "Panel",
            keywords: "organizaciones todas directorio clientes",
          },
          {
            label: "Organizaciones · Activas",
            shortLabel: "Organizaciones activas",
            to: "/organizations?status=Activa",
            icon: "organization",
            group: "Filtro",
            keywords: "organizaciones activas cliente estado",
          },
          {
            label: "Organizaciones · En prueba",
            shortLabel: "En periodo de prueba",
            to: "/organizations?status=En%20prueba",
            icon: "organization",
            group: "Filtro",
            keywords: "organizaciones prueba trial",
          },
          {
            label: "Organizaciones · Suspendidas",
            shortLabel: "Organizaciones suspendidas",
            to: "/organizations?status=Suspendida",
            icon: "organization",
            group: "Filtro",
            keywords: "suspender reactivar organizacion cliente estado",
          },
        ],
        "/settings": [
          {
            label: "Ajustes · Planes y límites comerciales",
            shortLabel: "Planes y límites comerciales",
            to: "/settings?tab=plans",
            icon: "settings",
            group: "Panel",
            keywords: "planes limites cuota almacenes personas",
          },
          {
            label: "Ajustes · Política de cobros",
            shortLabel: "Política de cobros",
            to: "/settings?tab=billing",
            icon: "billing",
            group: "Panel",
            keywords: "cobros facturacion impagos reintentos",
          },
          {
            label: "Ajustes · Soporte y seguridad",
            shortLabel: "Soporte y seguridad",
            to: "/settings?tab=security",
            icon: "audit",
            group: "Panel",
            keywords: "seguridad soporte sesiones mfa",
          },
          {
            label: "Ajustes · Correo y proveedores",
            shortLabel: "Correo y proveedores",
            to: "/settings?tab=notifications",
            icon: "mail",
            group: "Panel",
            keywords: "correo notificaciones smtp proveedores",
          },
        ],
      }
    : {
        "/": [
          {
            label: "Panel · Resumen general y KPIs",
            shortLabel: "Resumen general y KPIs",
            to: "/",
            icon: "dashboard",
            group: "Panel",
            keywords: "panel resumen kpis valor inventario",
          },
          {
            label: "Panel · Alertas de atención prioritaria",
            shortLabel: "Alertas de atención prioritaria",
            to: "/?panel=attention",
            icon: "warning",
            group: "Panel",
            keywords: "alertas atencion sin stock retraso caducar",
          },
          {
            label: "Panel · Estado operativo por almacén",
            shortLabel: "Estado operativo por almacén",
            to: "/?panel=warehouses",
            icon: "organization",
            group: "Panel",
            keywords: "almacenes estado operativo picking expedidas",
          },
          {
            label: "Panel · Actividad reciente",
            shortLabel: "Actividad reciente",
            to: "/?panel=activity",
            icon: "movements",
            group: "Panel",
            keywords: "actividad reciente ultimos movimientos",
          },
        ],
        "/inventory": [
          {
            label: "Inventario · Todos los artículos",
            shortLabel: "Todos los artículos",
            to: "/inventory",
            icon: "inventory",
            group: "Panel",
            keywords: "inventario todos articulos catalogo stock",
          },
          {
            label: "Inventario · Artículos bajo mínimo",
            shortLabel: "Artículos bajo mínimo",
            to: "/inventory?filter=low",
            icon: "inventory",
            group: "Filtro",
            keywords: "inventario stock bajo minimo reposicion alerta",
          },
          {
            label: "Inventario · Artículos sin stock",
            shortLabel: "Artículos sin stock",
            to: "/inventory?filter=out",
            icon: "inventory",
            group: "Filtro",
            keywords: "inventario sin stock agotado rotura",
          },
          {
            label: "Inventario · Artículos bloqueados",
            shortLabel: "Artículos bloqueados",
            to: "/inventory?filter=blocked",
            icon: "inventory",
            group: "Filtro",
            keywords: "inventario bloqueados cuarentena",
          },
          {
            label: "Inventario · Nuevo artículo",
            shortLabel: "Nuevo artículo",
            to: "/inventory?action=create",
            icon: "plus",
            group: "Acción",
            keywords: "nuevo articulo crear sku alta producto inventario",
          },
        ],
        "/movements": [
          {
            label: "Movimientos · Todos los movimientos",
            shortLabel: "Todos los movimientos",
            to: "/movements",
            icon: "movements",
            group: "Panel",
            keywords: "movimientos historial kardex todos",
          },
          {
            label: "Movimientos · Recepciones",
            shortLabel: "Movimientos de recepción",
            to: "/movements?tab=Recepci%C3%B3n",
            icon: "receipts",
            group: "Filtro",
            keywords: "movimientos recepcion entradas",
          },
          {
            label: "Movimientos · Expediciones",
            shortLabel: "Movimientos de expedición",
            to: "/movements?tab=Expedici%C3%B3n",
            icon: "shipments",
            group: "Filtro",
            keywords: "movimientos expedicion salidas",
          },
          {
            label: "Movimientos · Traspasos",
            shortLabel: "Movimientos de traspaso",
            to: "/movements?tab=Traspaso",
            icon: "movements",
            group: "Filtro",
            keywords: "movimientos traspaso entre almacenes",
          },
          {
            label: "Movimientos · Reubicaciones internas",
            shortLabel: "Reubicaciones internas",
            to: "/movements?tab=Reubicaci%C3%B3n",
            icon: "map",
            group: "Filtro",
            keywords: "movimientos reubicacion interna pasillo ubicacion",
          },
          {
            label: "Movimientos · Ajustes de inventario",
            shortLabel: "Ajustes de inventario",
            to: "/movements?tab=Ajuste",
            icon: "counts",
            group: "Filtro",
            keywords: "movimientos ajuste regularizacion",
          },
          {
            label: "Movimientos · Registrar ajuste manual",
            shortLabel: "Registrar ajuste manual",
            to: "/movements?action=adjust",
            icon: "plus",
            group: "Acción",
            keywords: "registrar ajuste manual stock variacion",
          },
        ],
        "/lots": [
          {
            label: "Lotes · Todos los lotes",
            shortLabel: "Todos los lotes",
            to: "/lots",
            icon: "lots",
            group: "Panel",
            keywords: "lotes todos trazabilidad",
          },
          {
            label: "Lotes · Próximos a caducar (FEFO)",
            shortLabel: "Próximos a caducar (FEFO)",
            to: "/lots?tab=expiring",
            icon: "lots",
            group: "Filtro",
            keywords: "lotes caducidad proximos caducar fefo urgente",
          },
          {
            label: "Lotes · Cámara de frío",
            shortLabel: "Cámara de frío",
            to: "/lots?tab=cold",
            icon: "lots",
            group: "Filtro",
            keywords: "lotes camara frio refrigerado cadena frio",
          },
          {
            label: "Lotes · Lotes bloqueados",
            shortLabel: "Lotes bloqueados",
            to: "/lots?tab=blocked",
            icon: "lots",
            group: "Filtro",
            keywords: "lotes bloqueados caducados retirada sanitaria",
          },
        ],
        "/map": [
          {
            label: "Mapa · Vista de ocupación",
            shortLabel: "Vista de ocupación de planta",
            to: "/map?mode=occupancy",
            icon: "map",
            group: "Panel",
            keywords: "mapa ocupacion planta pasillos estanterias",
          },
          {
            label: "Mapa · Rotación ABC en planta",
            shortLabel: "Rotación ABC en planta",
            to: "/map?mode=abc",
            icon: "reports",
            group: "Panel",
            keywords: "mapa rotacion abc clasificacion ubicaciones",
          },
          {
            label: "Mapa · Alertas de stock en planta",
            shortLabel: "Alertas de stock en planta",
            to: "/map?mode=alerts",
            icon: "warning",
            group: "Panel",
            keywords: "mapa alertas stock minimo bloqueadas",
          },
        ],
        "/receipts": [
          {
            label: "Recepciones · Todas las recepciones",
            shortLabel: "Todas las recepciones",
            to: "/receipts",
            icon: "receipts",
            group: "Panel",
            keywords: "recepciones todas entradas albaranes",
          },
          {
            label: "Recepciones · En descarga",
            shortLabel: "En descarga",
            to: "/receipts?tab=En%20descarga",
            icon: "receipts",
            group: "Filtro",
            keywords: "recepciones en descarga muelle",
          },
          {
            label: "Recepciones · Control de calidad",
            shortLabel: "Control de calidad",
            to: "/receipts?tab=Control%20de%20calidad",
            icon: "receipts",
            group: "Filtro",
            keywords: "recepciones control calidad revision",
          },
          {
            label: "Recepciones · Programadas",
            shortLabel: "Programadas",
            to: "/receipts?tab=Programada",
            icon: "receipts",
            group: "Filtro",
            keywords: "recepciones programadas previstas",
          },
          {
            label: "Recepciones · Con incidencia",
            shortLabel: "Con incidencia",
            to: "/receipts?tab=Incidencia",
            icon: "receipts",
            group: "Filtro",
            keywords: "recepciones incidencias discrepancias entrada",
          },
          {
            label: "Recepciones · Confirmadas",
            shortLabel: "Confirmadas",
            to: "/receipts?tab=Confirmada",
            icon: "receipts",
            group: "Filtro",
            keywords: "recepciones confirmadas completadas",
          },
          {
            label: "Recepciones · Nueva recepción",
            shortLabel: "Nueva recepción",
            to: "/receipts?action=create",
            icon: "plus",
            group: "Acción",
            keywords: "nueva recepcion entrada camion muelle albaran",
          },
        ],
        "/shipments": [
          {
            label: "Expediciones · Todas las expediciones",
            shortLabel: "Todas las expediciones",
            to: "/shipments",
            icon: "shipments",
            group: "Panel",
            keywords: "expediciones todas salidas pedidos",
          },
          {
            label: "Expediciones · Con retraso",
            shortLabel: "Con retraso",
            to: "/shipments?tab=Con%20retraso",
            icon: "shipments",
            group: "Filtro",
            keywords: "expediciones retraso corte urgente pedidos",
          },
          {
            label: "Expediciones · En picking",
            shortLabel: "En picking activo",
            to: "/shipments?tab=En%20picking",
            icon: "shipments",
            group: "Filtro",
            keywords: "expediciones picking preparacion planta",
          },
          {
            label: "Expediciones · Empaquetadas",
            shortLabel: "Empaquetadas en muelle",
            to: "/shipments?tab=Empaquetado",
            icon: "shipments",
            group: "Filtro",
            keywords: "expediciones empaquetadas listas carga muelle",
          },
          {
            label: "Expediciones · Expedidas",
            shortLabel: "Expedidas en ruta",
            to: "/shipments?tab=Expedido",
            icon: "shipments",
            group: "Filtro",
            keywords: "expediciones expedidas enviadas camion ruta",
          },
        ],
        "/transfers/new": [
          {
            label: "Traspasos · Nuevo traspaso (Origen y destino)",
            shortLabel: "Nuevo traspaso (Origen y destino)",
            to: "/transfers/new",
            icon: "movements",
            group: "Panel",
            keywords: "traspasos nuevo origen destino entre almacenes",
          },
          {
            label: "Traspasos · Traspasos en curso y registrados",
            shortLabel: "Traspasos en curso y registrados",
            to: "/transfers/new?panel=history",
            icon: "movements",
            group: "Panel",
            keywords: "traspasos en curso registrados recogida recepcion",
          },
        ],
        "/counts": [
          {
            label: "Recuentos · Todos los recuentos",
            shortLabel: "Todos los recuentos",
            to: "/counts",
            icon: "counts",
            group: "Panel",
            keywords: "recuentos todos ciclicos inventario",
          },
          {
            label: "Recuentos · Pendientes de aprobar",
            shortLabel: "Pendientes de aprobar",
            to: "/counts?tab=Pendiente%20de%20aprobar",
            icon: "counts",
            group: "Filtro",
            keywords: "recuentos pendientes aprobar diferencias ajuste",
          },
          {
            label: "Recuentos · En curso",
            shortLabel: "En curso",
            to: "/counts?tab=En%20curso",
            icon: "counts",
            group: "Filtro",
            keywords: "recuentos en curso operario contando",
          },
          {
            label: "Recuentos · Programados",
            shortLabel: "Programados",
            to: "/counts?tab=Programado",
            icon: "counts",
            group: "Filtro",
            keywords: "recuentos programados pendientes iniciar",
          },
          {
            label: "Recuentos · Aprobados",
            shortLabel: "Aprobados",
            to: "/counts?tab=Aprobado",
            icon: "counts",
            group: "Filtro",
            keywords: "recuentos aprobados cerrados",
          },
          {
            label: "Recuentos · Nuevo recuento cíclico",
            shortLabel: "Nuevo recuento cíclico",
            to: "/counts?action=create",
            icon: "plus",
            group: "Acción",
            keywords: "nuevo recuento ciclico auditoria inventario",
          },
        ],
        "/reports": [
          {
            label: "Informes · Mermas y diferencias",
            shortLabel: "Mermas y diferencias",
            to: "/reports?tab=shrinkage",
            icon: "reports",
            group: "Informes",
            keywords:
              "informes mermas diferencias roturas perdidas ajustes inventario",
          },
          {
            label: "Informes · Ocupación y rotación ABC",
            shortLabel: "Ocupación y rotación ABC",
            to: "/reports?tab=abc",
            icon: "reports",
            group: "Informes",
            keywords:
              "informes ocupacion rotacion abc clasificacion picking exactitud",
          },
          {
            label: "Informes · Rendimiento por almacén",
            shortLabel: "Rendimiento por almacén",
            to: "/reports?tab=operations",
            icon: "reports",
            group: "Informes",
            keywords:
              "informes rendimiento almacen operaciones sla corte expediciones",
          },
        ],
        "/settings/people": [
          {
            label: "Configuración · Usuarios y permisos",
            shortLabel: "Usuarios y permisos",
            to: "/settings/people?tab=people",
            icon: "people",
            group: "Configuración",
            keywords: "configuracion usuarios permisos personas roles accesos",
          },
          {
            label: "Configuración · Invitar persona",
            shortLabel: "Invitar persona",
            to: "/settings/people?tab=people&action=invite",
            icon: "plus",
            group: "Acción",
            keywords: "invitar persona nuevo usuario alta miembro equipo",
          },
          {
            label: "Configuración · Preferencias generales (FEFO / Corte)",
            shortLabel: "Preferencias generales (FEFO / Corte)",
            to: "/settings/people?tab=general",
            icon: "settings",
            group: "Configuración",
            keywords:
              "configuracion general fefo fifo hora corte preferencias",
          },
          {
            label: "Configuración · Almacenes y sedes",
            shortLabel: "Almacenes y sedes",
            to: "/settings/people?tab=warehouses",
            icon: "organization",
            group: "Configuración",
            keywords: "configuracion almacenes sedes ubicaciones alta almacen",
          },
          {
            label: "Configuración · Facturación y plan",
            shortLabel: "Facturación y plan",
            to: "/settings/people?tab=billing",
            icon: "billing",
            group: "Configuración",
            keywords:
              "configuracion facturacion plan suscripcion facturas cif",
          },
        ],
      };

  const advancedSearchItems = Object.entries(segmentPanelsByTo).flatMap(
    ([segmentTo, panels]) =>
      panels
        .filter((p) => p.to !== segmentTo)
        .map((p) => ({
          ...p,
          segmentKey: segmentTo,
        })),
  );

  const rootSearchItems: (NavigationItem & {
    keywords: string;
    group?: string;
    segmentKey?: string;
    panelCount?: number;
  })[] = [
    ...navigation.map((n) => ({
      ...n,
      keywords: n.section ? n.section : "",
      group: "Página",
      segmentKey: segmentPanelsByTo[n.to] ? n.to : undefined,
      panelCount: segmentPanelsByTo[n.to]?.length,
    })),
    ...(backoffice
      ? []
      : [
          {
            label: "Cambiar de organización",
            to: "/organizations",
            icon: "organization" as IconName,
            group: "Cuenta",
            keywords: "organizaciones empresas workspace cambiar",
          },
        ]),
  ];

  const searchableItems: (NavigationItem & {
    keywords: string;
    group?: string;
    segmentKey?: string;
    panelCount?: number;
  })[] = [...rootSearchItems, ...advancedSearchItems];

  const normalizeText = (value: string) =>
    value
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase();

  const buildTargetUrl = (rawTo: string) => {
    if (backoffice || rawTo === "/organizations") return rawTo;
    const currentWh = new URLSearchParams(location.search).get("warehouse");
    if (!currentWh) return rawTo;
    const [pathname, rawSearch = ""] = rawTo.split("?");
    const nextParams = new URLSearchParams(rawSearch);
    if (!nextParams.has("warehouse")) {
      nextParams.set("warehouse", currentWh);
    }
    const qs = nextParams.toString();
    return qs ? `${pathname}?${qs}` : pathname;
  };

  const activeSegmentMeta = activeSegment
    ? navigation.find((n) => n.to === activeSegment) || null
    : null;

  const basePaletteItems = activeSegment
    ? (segmentPanelsByTo[activeSegment] || []).map((p) => ({
        ...p,
        label: p.shortLabel,
        segmentKey: undefined,
        panelCount: undefined,
      }))
    : query.trim()
      ? searchableItems
      : rootSearchItems;

  const filteredSearchItems = basePaletteItems.filter((n) => {
    const q = normalizeText(query.trim());
    if (!q) return true;
    return (
      normalizeText(n.label).includes(q) ||
      normalizeText(n.keywords).includes(q) ||
      (n.group && normalizeText(n.group).includes(q))
    );
  });
  const safeActiveIndex =
    filteredSearchItems.length > 0
      ? Math.min(activeIndex, filteredSearchItems.length - 1)
      : 0;

  const enterSegment = (segmentKey: string) => {
    if (!segmentPanelsByTo[segmentKey]) return;
    setActiveSegment(segmentKey);
    setQuery("");
    setActiveIndex(0);
    scrollSearchItemIntoView(0);
  };

  const exitSegment = () => {
    if (!activeSegment) return;
    const prevIdx = rootSearchItems.findIndex((item) => item.to === activeSegment);
    setActiveSegment(null);
    setQuery("");
    const targetIdx = prevIdx >= 0 ? prevIdx : 0;
    setActiveIndex(targetIdx);
    scrollSearchItemIntoView(targetIdx);
  };

  const scrollSearchItemIntoView = (index: number) => {
    const items = searchListRef.current?.querySelectorAll<HTMLElement>(
      "[data-search-index]",
    );
    items?.[index]?.scrollIntoView({ block: "nearest" });
  };

  useEffect(() => {
    const handler = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setActiveSegment(null);
        setActiveIndex(0);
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
    <div className={`app-shell ${!navOpen ? "nav-collapsed" : ""}`}>
      <a className="skip-link" href="#main">
        Saltar al contenido
      </a>
      <header className="topbar">
        <button
          type="button"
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
        <button
          type="button"
          className="quick-search"
          onClick={() => {
            setMenu(false);
            setQuery("");
            setActiveSegment(null);
            setActiveIndex(0);
            setSearch(true);
          }}
          aria-label="Buscar páginas"
          title="Buscar páginas y funciones (Ctrl+K)"
        >
          <Icon name="search" size={16} />
          <span>Buscar…</span>
          <kbd>Ctrl K</kbd>
        </button>
        <nav>
          {navigation.map((item) => (
            <div key={item.to}>
              {item.section && <p className="nav-section">{item.section}</p>}
              <NavLink
                end={item.to === "/"}
                to={buildTargetUrl(item.to)}
                title={item.label}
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
          <button
            type="button"
            className="nav-item sidebar-collapse-btn"
            aria-label={navOpen ? "Ocultar menú" : "Expandir menú"}
            title={navOpen ? "Ocultar menú" : "Expandir menú"}
            onClick={() => {
              if (menu) setMenu(false);
              else setNavOpen((v) => !v);
            }}
          >
            <Icon name={navOpen ? "sidebarClose" : "sidebarOpen"} size={18} />
            <span>Ocultar menú</span>
          </button>
        </div>
      </aside>
      <main id="main" className="main-content" inert={menu || undefined}>
        {children}
      </main>
      {search && (
        <Modal title="Ir a una página o función" onClose={() => setSearch(false)}>
          <div
            onKeyDown={(e) => {
              if (
                activeSegment &&
                (e.key === "ArrowLeft" ||
                  (e.key === "Backspace" && query.length === 0))
              ) {
                const inputEl =
                  e.target instanceof HTMLInputElement ? e.target : null;
                if (
                  query.length === 0 ||
                  (inputEl &&
                    inputEl.selectionStart === 0 &&
                    inputEl.selectionEnd === 0)
                ) {
                  e.preventDefault();
                  exitSegment();
                  return;
                }
              }
              if (filteredSearchItems.length === 0) return;
              if (e.key === "ArrowRight" && !activeSegment) {
                const selected = filteredSearchItems[safeActiveIndex];
                if (selected?.segmentKey) {
                  e.preventDefault();
                  enterSegment(selected.segmentKey);
                  return;
                }
              } else if (e.key === "ArrowDown") {
                e.preventDefault();
                const next = (safeActiveIndex + 1) % filteredSearchItems.length;
                setActiveIndex(next);
                scrollSearchItemIntoView(next);
              } else if (e.key === "ArrowUp") {
                e.preventDefault();
                const prev =
                  (safeActiveIndex - 1 + filteredSearchItems.length) %
                  filteredSearchItems.length;
                setActiveIndex(prev);
                scrollSearchItemIntoView(prev);
              } else if (e.key === "Home") {
                e.preventDefault();
                setActiveIndex(0);
                scrollSearchItemIntoView(0);
              } else if (e.key === "End") {
                e.preventDefault();
                const last = filteredSearchItems.length - 1;
                setActiveIndex(last);
                scrollSearchItemIntoView(last);
              } else if (e.key === "Enter") {
                const selected = filteredSearchItems[safeActiveIndex];
                if (selected) {
                  e.preventDefault();
                  setSearch(false);
                  if (!backoffice && selected.to === "/organizations") {
                    setOrgNotice("");
                    setOrgModal(true);
                  } else {
                    navigate(buildTargetUrl(selected.to));
                  }
                }
              }
            }}
          >
            <SearchInput
              autoFocus
              value={query}
              onChange={(val) => {
                setQuery(val);
                setActiveIndex(0);
              }}
              placeholder={
                activeSegmentMeta
                  ? `Filtrar paneles de ${activeSegmentMeta.label}…`
                  : "Buscar en la navegación"
              }
            />
            {activeSegmentMeta && (
              <div className="search-segment-header">
                <button
                  type="button"
                  className="search-segment-back"
                  onClick={exitSegment}
                >
                  <Icon name="back" size={14} />
                  <span>Secciones</span>
                </button>
                <span className="muted">/</span>
                <span className="search-segment-title">
                  <Icon name={activeSegmentMeta.icon} size={15} />
                  <strong>{activeSegmentMeta.label}</strong>
                </span>
                <span className="search-segment-hint muted">
                  ← volver · Enter abrir
                </span>
              </div>
            )}
            <div ref={searchListRef} className="search-palette-list">
              {filteredSearchItems.map((n, idx) => {
                const isSelected = idx === safeActiveIndex;
                return (
                  <Link
                    key={`${n.to}-${n.label}`}
                    to={buildTargetUrl(n.to)}
                    data-search-index={idx}
                    aria-current={isSelected ? "true" : undefined}
                    className={`nav-item ${isSelected ? "active" : ""}`}
                    onMouseEnter={() => setActiveIndex(idx)}
                    onClick={(e) => {
                      setSearch(false);
                      if (!backoffice && n.to === "/organizations") {
                        e.preventDefault();
                        setOrgNotice("");
                        setOrgModal(true);
                      }
                    }}
                  >
                    <Icon name={n.icon} />
                    <span>{n.label}</span>
                    {!activeSegment && n.panelCount ? (
                      <span
                        className="search-segment-pill"
                        title="Pulsa flecha derecha (→) o haz clic para ver sus paneles"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          if (n.segmentKey) enterSegment(n.segmentKey);
                        }}
                      >
                        {n.panelCount} paneles →
                      </span>
                    ) : (
                      n.group && <Badge>{n.group}</Badge>
                    )}
                    <Icon name="arrow" size={15} />
                  </Link>
                );
              })}
            </div>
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
