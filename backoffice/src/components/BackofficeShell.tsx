import { useEffect, useId, useMemo, useRef, useState } from "react";
import type { KeyboardEvent, ReactNode } from "react";
import { Link, NavLink, useNavigate } from "react-router-dom";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import {
  globalSearch,
  searchPlaceholder,
  sections,
} from "../consumers/filters";
import { isFailing } from "../consumers/status";
import { EsBrandMark, EsIcon } from "./icons";
import type { EsIconName } from "./icons";
import { EsNotice } from "./es";
import { PreferencesDialog } from "./PreferencesDialog";
import {
  initials,
  useCtrlK,
  useDebouncedAnnouncement,
  usePopover,
  useShellTop,
} from "./helpers";

function NavItem({
  to,
  icon,
  label,
  end,
  count,
  srLabel,
  onNavigate,
}: {
  to: string;
  icon: EsIconName;
  label: string;
  end?: boolean;
  count?: number;
  /** Qué cuenta el contador, para el lector de pantalla (p. ej. «cobros fallidos»). */
  srLabel?: string;
  onNavigate: () => void;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      onClick={onNavigate}
      className={({ isActive }) =>
        `es-nav__item ${isActive ? "is-active" : ""}`.trim()
      }
    >
      <EsIcon name={icon} />
      {label}
      {count ? (
        <>
          <span className="es-count es-count--danger" aria-hidden="true">
            {count}
          </span>
          <span className="es-sr-only">
            , {count}
            {srLabel ? ` ${srLabel}` : ""}
          </span>
        </>
      ) : null}
    </NavLink>
  );
}

function GlobalSearch() {
  const { organizations, people, invoices, preferences } = useBackoffice();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const trigger = useRef<HTMLButtonElement>(null);
  // El contenedor engloba input, botón de cierre y opciones: Tab entre ellos no cierra el panel.
  const { open, setOpen, ref } = usePopover({ triggerRef: trigger });
  const input = useRef<HTMLInputElement>(null);

  useCtrlK(() => {
    setOpen(true);
    input.current?.focus();
    input.current?.select();
  });

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

  // Las personas se cargan al enfocar el buscador, no al arrancar.
  const searchPeople = preferences.search.people;
  useEffect(() => {
    if (open && searchPeople) void backofficeConsumer.ensure("people");
  }, [open, searchPeople]);

  const results = useMemo(
    () =>
      globalSearch(
        query,
        { organizations, people, invoices },
        preferences.search,
      ),
    [query, organizations, people, invoices, preferences.search],
  );

  const searching = query.trim() !== "";
  const items = searching ? results : sections;
  // Se anuncia el recuento cuando se deja de teclear, no en cada pulsación.
  const resultCount = useDebouncedAnnouncement(
    open && searching
      ? results.length === 0
        ? "Sin resultados"
        : `${results.length} ${results.length === 1 ? "resultado" : "resultados"}`
      : "",
  );
  const listId = useId();
  const [active, setActive] = useState(-1);
  const optionId = (i: number) => `${listId}-${i}`;
  const activeItem = open ? items[active] : undefined;
  const go = (to: string) => {
    setOpen(false);
    setQuery("");
    setActive(-1);
    // Con el panel superpuesto (≤720px) el foco vuelve a la lupa; en escritorio está oculta y no hace nada.
    trigger.current?.focus();
    navigate(to);
  };
  const move = (next: number) => {
    setOpen(true);
    setActive(next);
    document.getElementById(optionId(next))?.scrollIntoView?.({ block: "nearest" });
  };
  const onKeyDown = (e: KeyboardEvent<HTMLInputElement>) => {
    const last = items.length - 1;
    switch (e.key) {
      case "ArrowDown":
        e.preventDefault();
        if (last >= 0) move(open && active < last ? active + 1 : 0);
        break;
      case "ArrowUp":
        e.preventDefault();
        if (last >= 0) move(open && active > 0 ? active - 1 : last);
        break;
      case "Home":
        if (open && last >= 0) {
          e.preventDefault();
          move(0);
        }
        break;
      case "End":
        if (open && last >= 0) {
          e.preventDefault();
          move(last);
        }
        break;
      case "Enter":
        // Solo navega si el usuario ha elegido una opción con las flechas, o si
        // hay una búsqueda activa (entonces, la primera, como hasta ahora).
        if (open && activeItem) go(activeItem.to);
        else if (searching && results[0]) go(results[0].to);
        break;
      case "Escape":
        if (open) {
          e.preventDefault();
          setOpen(false);
          setActive(-1);
          trigger.current?.focus();
        }
        break;
    }
  };

  return (
    <>
    <button
      ref={trigger}
      type="button"
      className="es-btn es-btn--ghost es-btn--icon bo-search-toggle"
      aria-label="Buscar"
      aria-expanded={open}
      aria-controls="bo-search-panel"
      onClick={() => setOpen(true)}
    >
      <EsIcon name="search" />
    </button>
    <div
      id="bo-search-panel"
      ref={ref}
      className={`es-input-group es-input-group--end bo-search bo-popover ${open ? "is-open" : ""}`.trim()}
      style={{ width: 400 }}
    >
      <EsIcon name="search" />
      <input
        ref={input}
        className="es-input es-input--sm"
        placeholder={searchPlaceholder(preferences.search)}
        aria-label={searchPlaceholder(preferences.search)}
        aria-keyshortcuts="Control+K Meta+K"
        role="combobox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-autocomplete="list"
        aria-activedescendant={activeItem ? optionId(active) : undefined}
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setActive(-1);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={onKeyDown}
      />
      <span className="es-input-group__end">
        <span className="es-kbd">Ctrl K</span>
        <button
          type="button"
          className="es-btn es-btn--ghost es-btn--sm es-btn--icon bo-search-close"
          aria-label="Cerrar búsqueda"
          onClick={() => {
            setOpen(false);
            setActive(-1);
            trigger.current?.focus();
          }}
        >
          <EsIcon name="close" />
        </button>
      </span>
      <span className="es-sr-only" role="status">
        {resultCount}
      </span>
      {open && (
        <div
          id={listId}
          className="es-menu bo-search-menu"
          role="listbox"
          aria-label={searching ? "Resultados de la búsqueda" : "Ir a"}
        >
          {!searching && (
            <div className="es-menu__label" aria-hidden="true">
              Ir a
            </div>
          )}
          {searching && results.length === 0 && (
            <div className="es-menu__label" aria-hidden="true">
              Sin resultados
            </div>
          )}
          {items.map((result, i) => (
            <div
              key={result.key}
              id={optionId(i)}
              className={`es-menu__item ${i === active ? "is-highlighted" : ""}`.trim()}
              role="option"
              aria-selected={i === active}
              tabIndex={-1}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => go(result.to)}
            >
              <span className="es-menu__main">
                <span>{result.label}</span>
                {result.sub && (
                  <span className="es-menu__sub">{result.sub}</span>
                )}
              </span>
            </div>
          ))}
        </div>
      )}
    </div>
    </>
  );
}

const appUrl = import.meta.env.VITE_APP_URL;

function AccountMenu() {
  const { currentStaff } = useBackoffice();
  const trigger = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const { open, setOpen, ref } = usePopover({ triggerRef: trigger });
  const [notice, setNotice] = useState("");
  const [preferences, setPreferences] = useState(false);
  const closePreferences = () => {
    setPreferences(false);
    trigger.current?.focus();
  };
  const staffInitials = initials(currentStaff.name);
  const signOut = async () => {
    setOpen(false);
    // El ítem se desmonta con el foco dentro: se devuelve al disparador.
    trigger.current?.focus();
    try {
      await backofficeConsumer.signOut();
    } catch (error) {
      setNotice((error as Error).message);
    }
  };
  return (
    <div className="bo-popover" ref={ref}>
      <button
        ref={trigger}
        className="es-btn es-btn--ghost"
        type="button"
        aria-label={`Tu cuenta: ${currentStaff.name}, ${currentStaff.role}`}
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        style={{ gap: 8, padding: "0 8px 0 4px" }}
        onClick={() => setOpen(!open)}
      >
        <span className="es-avatar" aria-hidden="true">
          {staffInitials}
        </span>
        <span
          className="bo-user-text"
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: "flex-start",
            lineHeight: "16px",
          }}
        >
          <span style={{ fontSize: 13, fontWeight: 600, color: "var(--ink)" }}>
            {currentStaff.name}
          </span>
          <span
            style={{
              fontSize: 12,
              fontWeight: 500,
              color: "var(--ink-tertiary)",
            }}
          >
            {currentStaff.role}
          </span>
        </span>
      </button>
      {open && (
        <div className="es-menu bo-account-menu" id={panelId}>
          <div className="bo-account-head">
            <span className="es-avatar" aria-hidden="true">
              {staffInitials}
            </span>
            <span className="es-menu__main">
              <span className="body-strong">{currentStaff.name}</span>
              <span className="es-menu__sub">{currentStaff.email}</span>
              <span className="es-menu__sub">{currentStaff.role}</span>
            </span>
          </div>
          <div className="es-menu__sep" aria-hidden="true" />
          <button
            className="es-menu__item"
            type="button"
            onClick={() => {
              setOpen(false);
              setPreferences(true);
            }}
          >
            <EsIcon name="user" />
            Preferencias
          </button>
          {appUrl && (
            <a
              className="es-menu__item"
              href={appUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => {
                setOpen(false);
                trigger.current?.focus();
              }}
            >
              <EsIcon name="external-link" />
              Ir a la app
              <span className="es-sr-only"> (se abre en una pestaña nueva)</span>
            </a>
          )}
          <div className="es-menu__sep" aria-hidden="true" />
          <button
            className="es-menu__item es-menu__item--danger"
            type="button"
            onClick={signOut}
          >
            <EsIcon name="logout" />
            Cerrar sesión
          </button>
        </div>
      )}
      <EsNotice
        notice={notice}
        onClose={() => {
          setNotice("");
          trigger.current?.focus();
        }}
      />
      {preferences && <PreferencesDialog onClose={closePreferences} />}
    </div>
  );
}

export function BackofficeShell({ children }: { children: ReactNode }) {
  const { invoices } = useBackoffice();
  const [menu, setMenu] = useState(false);
  const burgerRef = useRef<HTMLButtonElement>(null);
  const sideId = useId();
  // Cierra y devuelve el foco al botón de navegación (el panel pasa a display:none).
  const close = () => {
    setMenu(false);
    burgerRef.current?.focus();
  };
  // Escape cierra el menú móvil abierto.
  useEffect(() => {
    if (!menu) return;
    const onKey = (e: globalThis.KeyboardEvent) => {
      if (e.key === "Escape" && !e.defaultPrevented) close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [menu]);
  // Al pasar a escritorio el burger y el scrim se ocultan: si el menú seguía
  // abierto, el contenido quedaría inerte sin forma de cerrarlo.
  useEffect(() => {
    if (!menu || typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(min-width: 861px)");
    const onChange = () => {
      if (mq.matches) setMenu(false);
    };
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, [menu]);
  const failed = invoices.filter(isFailing).length;
  const topRef = useShellTop();

  return (
    <div className="shell">
      <a className="bo-skip" href="#main">
        Saltar al contenido
      </a>
      <div className="shell-top" ref={topRef}>
        <header className="es-topbar" style={{ gap: 12 }}>
          <button
            className="es-btn es-btn--ghost es-btn--icon bo-burger"
            type="button"
            ref={burgerRef}
            aria-label="Navegación"
            aria-expanded={menu}
            aria-controls={sideId}
            onClick={() => setMenu(!menu)}
          >
            <EsIcon name={menu ? "close" : "menu"} />
          </button>
          <Link
            className="es-brand"
            to="/"
            aria-label="Backoffice de Estiba, ir al inicio"
            style={{ padding: 4, borderRadius: 8 }}
          >
            <EsBrandMark />
          </Link>
          <span className="es-staff-badge">Backoffice</span>
          <div style={{ flexGrow: 1 }} />
          <GlobalSearch />
          <AccountMenu />
        </header>
      </div>
      {menu && (
        // Solo para ratón y táctil: Escape y el botón de menú cierran con teclado.
        <div className="bo-nav-scrim" aria-hidden="true" onClick={close} />
      )}
      <div
        className={`shell-side ${menu ? "is-open" : ""}`.trim()}
        id={sideId}
      >
        <aside className="es-sidebar">
          <nav
            className="es-nav"
            aria-label="Backoffice"
            style={{ paddingTop: 12 }}
          >
            <ul className="es-nav__list" role="list">
              <li>
                <NavItem
                  to="/"
                  end
                  icon="dashboard"
                  label="Inicio"
                  onNavigate={close}
                />
              </li>
            </ul>
            <span className="es-nav__group" id={`${sideId}-clientes`}>
              Clientes
            </span>
            <ul
              className="es-nav__list"
              role="list"
              aria-labelledby={`${sideId}-clientes`}
            >
              <li>
                <NavItem
                  to="/organizations"
                  icon="organization"
                  label="Organizaciones"
                  onNavigate={close}
                />
              </li>
              <li>
                <NavItem
                  to="/people"
                  icon="people"
                  label="Personas"
                  onNavigate={close}
                />
              </li>
            </ul>
            <span className="es-nav__group" id={`${sideId}-cobros`}>
              Cobros
            </span>
            <ul
              className="es-nav__list"
              role="list"
              aria-labelledby={`${sideId}-cobros`}
            >
              <li>
                <NavItem
                  to="/billing"
                  icon="billing"
                  label="Facturas y cobros"
                  count={failed}
                  srLabel={failed === 1 ? "cobro fallido" : "cobros fallidos"}
                  onNavigate={close}
                />
              </li>
            </ul>
            <span className="es-nav__group" id={`${sideId}-control`}>
              Control
            </span>
            <ul
              className="es-nav__list"
              role="list"
              aria-labelledby={`${sideId}-control`}
            >
              <li>
                <NavItem
                  to="/audit"
                  icon="audit"
                  label="Auditoría"
                  onNavigate={close}
                />
              </li>
            </ul>
          </nav>
          <div style={{ flexGrow: 1 }} />
          <nav
            className="es-nav"
            aria-label="Equipo y ajustes"
            style={{
              paddingTop: 8,
              paddingBottom: 12,
              borderTop: "1px solid var(--line)",
            }}
          >
            <ul className="es-nav__list" role="list">
              <li>
                <NavItem
                  to="/team"
                  icon="shield-check"
                  label="Equipo de Estiba"
                  onNavigate={close}
                />
              </li>
              <li>
                <NavItem
                  to="/settings"
                  icon="settings"
                  label="Ajustes de la plataforma"
                  onNavigate={close}
                />
              </li>
            </ul>
          </nav>
        </aside>
      </div>
      <div className="shell-body" inert={menu || undefined}>
        {children}
      </div>
    </div>
  );
}
