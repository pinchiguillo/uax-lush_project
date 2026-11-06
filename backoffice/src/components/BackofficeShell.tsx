import { useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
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
import { initials, useCtrlK, usePopover, useShellTop } from "./helpers";

function NavItem({
  to,
  icon,
  label,
  end,
  count,
  title,
  onNavigate,
}: {
  to: string;
  icon: EsIconName;
  label: string;
  end?: boolean;
  count?: number;
  title?: string;
  onNavigate: () => void;
}) {
  return (
    <NavLink
      to={to}
      end={end}
      title={title}
      onClick={onNavigate}
      className={({ isActive }) =>
        `es-nav__item ${isActive ? "is-active" : ""}`.trim()
      }
    >
      <EsIcon name={icon} />
      {label}
      {count ? (
        <span className="es-count es-count--danger">{count}</span>
      ) : null}
    </NavLink>
  );
}

function GlobalSearch() {
  const { organizations, people, invoices, preferences } = useBackoffice();
  const navigate = useNavigate();
  const [query, setQuery] = useState("");
  const { open, setOpen, ref } = usePopover();
  const input = useRef<HTMLInputElement>(null);

  useCtrlK(() => {
    setOpen(true);
    input.current?.focus();
    input.current?.select();
  });

  useEffect(() => {
    if (open) input.current?.focus();
  }, [open]);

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
  const go = (to: string) => {
    setOpen(false);
    setQuery("");
    navigate(to);
  };

  return (
    <div
      ref={ref}
      className={`es-input-group es-input-group--end bo-search bo-popover ${open ? "is-open" : ""}`.trim()}
      style={{ width: 400 }}
    >
      <EsIcon name="search" />
      <input
        ref={input}
        className="es-input es-input--sm"
        placeholder={searchPlaceholder(preferences.search)}
        aria-label="Buscar en el backoffice"
        value={query}
        onChange={(e) => {
          setQuery(e.target.value);
          setOpen(true);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && results[0]) go(results[0].to);
        }}
      />
      <span className="es-input-group__end">
        <span className="es-kbd">Ctrl K</span>
      </span>
      {open && (
        <div className="es-menu bo-search-menu" role="menu">
          {!searching && <div className="es-menu__label">Ir a</div>}
          {searching && results.length === 0 && (
            <div className="es-menu__label">Sin resultados</div>
          )}
          {(searching ? results : sections).map((result) => (
            <button
              key={result.key}
              className="es-menu__item"
              role="menuitem"
              type="button"
              onClick={() => go(result.to)}
            >
              <span className="es-menu__main">
                <span>{result.label}</span>
                {result.sub && (
                  <span className="es-menu__sub">{result.sub}</span>
                )}
              </span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

const appUrl = import.meta.env.VITE_APP_URL;

function AccountMenu() {
  const { currentStaff } = useBackoffice();
  const { open, setOpen, ref } = usePopover();
  const trigger = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState("");
  const [preferences, setPreferences] = useState(false);
  const closePreferences = () => {
    setPreferences(false);
    trigger.current?.focus();
  };
  const staffInitials = initials(currentStaff.name);
  const signOut = async () => {
    setOpen(false);
    try {
      await backofficeConsumer.signOut();
    } catch (error) {
      setNotice((error as Error).message);
    }
  };
  return (
    <div
      className="bo-popover"
      ref={ref}
      onKeyDown={(e) => {
        if (e.key === "Escape") trigger.current?.focus();
      }}
    >
      <button
        ref={trigger}
        className="es-btn es-btn--ghost"
        type="button"
        aria-label={`Tu cuenta: ${currentStaff.name}, ${currentStaff.role}`}
        aria-haspopup="menu"
        aria-expanded={open}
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
        <div className="es-menu bo-account-menu" role="menu" aria-label="Tu cuenta">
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
          <div className="es-menu__sep" />
          <button
            className="es-menu__item"
            role="menuitem"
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
              role="menuitem"
              href={appUrl}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => setOpen(false)}
            >
              <EsIcon name="external-link" />
              Ir a la app
            </a>
          )}
          <div className="es-menu__sep" />
          <button
            className="es-menu__item es-menu__item--danger"
            role="menuitem"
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
  const close = () => setMenu(false);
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
            aria-label={menu ? "Cerrar navegación" : "Abrir navegación"}
            aria-expanded={menu}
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
        <button
          className="bo-nav-scrim"
          type="button"
          aria-label="Cerrar navegación"
          onClick={close}
        />
      )}
      <div className={`shell-side ${menu ? "is-open" : ""}`.trim()}>
        <aside className="es-sidebar">
          <nav
            className="es-nav"
            aria-label="Backoffice"
            style={{ paddingTop: 12 }}
          >
            <NavItem
              to="/"
              end
              icon="dashboard"
              label="Inicio"
              onNavigate={close}
            />
            <div className="es-nav__group">Clientes</div>
            <NavItem
              to="/organizations"
              icon="organization"
              label="Organizaciones"
              onNavigate={close}
            />
            <NavItem
              to="/people"
              icon="people"
              label="Personas"
              onNavigate={close}
            />
            <div className="es-nav__group">Cobros</div>
            <NavItem
              to="/billing"
              icon="billing"
              label="Facturas y cobros"
              count={failed}
              title="Cobros fallidos"
              onNavigate={close}
            />
            <div className="es-nav__group">Control</div>
            <NavItem
              to="/audit"
              icon="audit"
              label="Auditoría"
              onNavigate={close}
            />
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
            <NavItem
              to="/team"
              icon="shield-check"
              label="Equipo de Estiba"
              onNavigate={close}
            />
            <NavItem
              to="/settings"
              icon="settings"
              label="Ajustes de la plataforma"
              onNavigate={close}
            />
          </nav>
        </aside>
      </div>
      <div className="shell-body" inert={menu || undefined}>
        {children}
      </div>
    </div>
  );
}
