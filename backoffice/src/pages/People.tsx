import { useEffect, useRef, useState } from "react";
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { Link, useLocation, useSearchParams } from "react-router-dom";
import { EsToast } from "../components/es";
import { initials, usePopover } from "../components/helpers";
import { EsIcon } from "../components/icons";
import type { EsIconName } from "../components/icons";
import { PersonActionDialog } from "../components/PersonActionDialog";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import { filterPeople, normalizeSearch } from "../consumers/filters";
import { hasActiveMfa, personActionBlocked } from "../consumers/personActions";
import { useCan } from "../consumers/roles";
import { personPill } from "../consumers/status";
import type { DirectoryPerson, PersonActionKind } from "../types";
import "./People.css";

const ALERT: Record<string, string> = {
  "": "es-alert",
  success: "es-alert es-alert--success",
  warning: "es-alert es-alert--warning",
  danger: "es-alert es-alert--danger",
};

const MENU: {
  kind: PersonActionKind;
  label: string;
  icon: EsIconName;
  shown: (p: DirectoryPerson) => boolean;
}[] = [
  {
    kind: "reset-mfa",
    label: "Restablecer la verificación en dos pasos",
    icon: "shield-check",
    shown: hasActiveMfa,
  },
  {
    kind: "close-sessions",
    label: "Cerrar sesiones abiertas",
    icon: "logout",
    shown: (p) => p.status !== "Invitación pendiente",
  },
  {
    kind: "password-link",
    label: "Enviar enlace de contraseña",
    icon: "lock",
    shown: (p) => p.status !== "Invitación pendiente",
  },
  {
    kind: "resend-invite",
    label: "Reenviar invitación",
    icon: "mail",
    shown: (p) => p.status === "Invitación pendiente",
  },
  {
    kind: "block",
    label: "Bloquear acceso",
    icon: "ban",
    shown: (p) => p.status === "Activa",
  },
  {
    kind: "unblock",
    label: "Desbloquear acceso",
    icon: "check",
    shown: (p) => p.status === "Bloqueada",
  },
];

function partir(text: string, needle: string): [string, string, string] {
  const i = needle ? normalizeSearch(text).indexOf(needle) : -1;
  if (i < 0) return [text, "", ""];
  return [
    text.slice(0, i),
    text.slice(i, i + needle.length),
    text.slice(i + needle.length),
  ];
}

function personFor(people: DirectoryPerson[], query: string | null) {
  return (query && people.find((p) => p.email === query)?.id) || null;
}

function Avatar({
  person,
  large,
}: {
  person: DirectoryPerson;
  large?: boolean;
}) {
  return (
    <span
      className={`es-avatar${large ? " es-avatar--lg" : ""}`}
      aria-hidden="true"
    >
      {person.name ? (
        initials(person.name)
      ) : (
        <EsIcon name="mail" size={large ? undefined : "sm"} />
      )}
    </span>
  );
}

export function People() {
  const { people, organizationTotals, status } = useBackoffice();
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const urlQuery = params.get("q");
  const [q, setQ] = useState(urlQuery ?? "");
  const [selId, setSelId] = useState<string | null>(() => personFor(people, urlQuery));
  const { key: locationKey } = useLocation();
  const seenKey = useRef(locationKey);
  const ownNavigation = useRef(false);
  const [dlg, setDlg] = useState<PersonActionKind | null>(null);
  const [toast, setToast] = useState("");
  const adminRef = useRef<HTMLButtonElement>(null);
  const {
    open: menuOpen,
    setOpen: setMenuOpen,
    ref: menuRef,
  } = usePopover({ triggerRef: adminRef });

  /* El buscador global y el menú lateral navegan con esta página ya montada. */
  useEffect(() => {
    if (seenKey.current === locationKey) return;
    seenKey.current = locationKey;
    if (ownNavigation.current) {
      ownNavigation.current = false;
      return;
    }
    setQ(urlQuery ?? "");
    setSelId(personFor(people, urlQuery));
  }, [locationKey, urlQuery, people]);

  const needle = normalizeSearch(q.trim());
  const match = filterPeople(people, q);
  const cur = match.find((p) => p.id === selId) ?? null;
  // El MFA solo viene con el detalle de la persona (Cognito): se pide al abrirla o si caduca.
  const detailKey = cur && cur.mfa !== "" ? `person:${cur.id}` : "";
  const detailStale = detailKey !== "" && status[detailKey]?.stale;
  // Sin esto, un fallo del detalle dejaría «Cargando…» para siempre.
  const detailError = detailKey !== "" ? status[detailKey]?.error : null;
  useEffect(() => {
    if (detailKey) void backofficeConsumer.ensure(detailKey);
  }, [detailKey, detailStale]);
  const resumen = !needle
    ? "Escribe un nombre o un correo para buscar en todas las organizaciones."
    : match.length === 0
      ? "Ninguna persona coincide."
      : `${match.length === 1 ? "1 persona coincide" : `${match.length} personas coinciden`} con «${q.trim()}».`;

  const search = (value: string) => {
    const next = value.trim() ? value : null;
    setQ(value);
    ownNavigation.current = true;
    setParams(next ? { q: next } : {}, { replace: true });
    if (selId && !filterPeople(people, value).some((p) => p.id === selId)) {
      setSelId(null);
    }
  };

  // El foco pasa al panel solo cuando la selección la origina el usuario,
  // no cuando viene de la URL al cargar.
  const paneTitleRef = useRef<HTMLHeadingElement>(null);
  const focusPane = useRef(false);
  const pick = (id: string) => {
    if (id === selId) {
      // Misma fila: setSelId no cambia y el efecto no corre; se enfoca directo.
      paneTitleRef.current?.focus();
      return;
    }
    focusPane.current = true;
    setSelId(id);
  };
  useEffect(() => {
    if (!selId) {
      focusPane.current = false;
      return;
    }
    if (!focusPane.current) return;
    focusPane.current = false;
    paneTitleRef.current?.focus();
  }, [selId]);

  // El foco vuelve a la fila tras el commit, cuando el fondo ya no es inerte:
  // con un setTimeout podía llegar antes y caer en <body>.
  const returnTo = useRef<string | null>(null);
  const closePane = () => {
    returnTo.current = selId;
    focusPane.current = false;
    setSelId(null);
    setMenuOpen(false);
  };
  useEffect(() => {
    if (selId || !returnTo.current) return;
    const id = returnTo.current;
    returnTo.current = null;
    document
      .querySelector<HTMLElement>(`tr[data-person="${id}"] button`)
      ?.focus();
  }, [selId]);

  // En ≤1180 px (mismo punto de corte que People.css) el panel se superpone
  // como un modal: el fondo queda inerte y Tab no sale del panel.
  const [overlay, setOverlay] = useState(
    () =>
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(max-width: 1180px)").matches,
  );
  useEffect(() => {
    if (typeof window.matchMedia !== "function") return;
    const mq = window.matchMedia("(max-width: 1180px)");
    const onChange = () => setOverlay(mq.matches);
    onChange();
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);
  const modalPane = overlay && cur !== null;
  // El marco del shell (skip link, barra superior, menú lateral) también queda
  // inerte mientras el panel es modal; <main> ya lo es vía su atributo.
  useEffect(() => {
    if (!modalPane) return;
    const marked: Element[] = [];
    document.querySelectorAll(".shell > *").forEach((el) => {
      if (el.classList.contains("shell-body") || el.hasAttribute("inert"))
        return;
      el.setAttribute("inert", "");
      marked.push(el);
    });
    return () => marked.forEach((el) => el.removeAttribute("inert"));
  }, [modalPane]);
  // Si el panel pasa a modal con el foco fuera (buscador global, menú lateral
  // o cambio de anchura), ese foco queda inerte: se lleva al título del panel.
  useEffect(() => {
    if (!modalPane) return;
    const title = paneTitleRef.current;
    const pane = title?.closest("aside");
    if (!title || (pane && pane.contains(document.activeElement))) return;
    title.focus();
  }, [modalPane]);
  const trapTab = (e: ReactKeyboardEvent<HTMLElement>) => {
    if (!modalPane || e.key !== "Tab" || e.defaultPrevented) return;
    const items = Array.from(
      e.currentTarget.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.getClientRects().length > 0);
    if (items.length === 0) return;
    const first = items[0];
    const last = items[items.length - 1];
    const active = document.activeElement;
    if (e.shiftKey && (active === first || active === e.currentTarget || active === paneTitleRef.current)) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  };

  // Escape solo cierra el panel si el foco está dentro de él (no el buscador
  // global, Preferencias, el menú de cuenta ni el campo de búsqueda).
  const onPaneKeyDown = (e: ReactKeyboardEvent<HTMLElement>) => {
    trapTab(e);
    if (e.key !== "Escape" || e.defaultPrevented) return;
    if (dlg !== null || menuOpen) return;
    e.preventDefault();
    closePane();
  };

  const closeDialog = () => {
    setDlg(null);
    setTimeout(() => {
      if (document.activeElement === document.body) adminRef.current?.focus();
    });
  };

  const ask = (kind: PersonActionKind) => {
    setMenuOpen(false);
    setDlg(kind);
  };

  const mark = (parts: [string, string, string], weight?: number): ReactNode =>
    parts[1] ? (
      <>
        {parts[0]}
        <mark
          className="bo-mark"
          style={weight ? { fontWeight: weight } : undefined}
        >
          {parts[1]}
        </mark>
        {parts[2]}
      </>
    ) : (
      parts[0]
    );

  return (
    <div className={`work page-people${cur ? " has-pane" : ""}`}>
      <main
        id="main"
        tabIndex={-1}
        inert={modalPane || undefined}
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 16,
          minWidth: 0,
          padding: "24px 24px 32px",
        }}
      >
        <div className="es-page-head">
          <div>
            <h1 className="es-page-title">Personas</h1>
            <p className="es-page-sub">
              <span>
                {people.filter((p) => p.status !== "Invitación pendiente").length} personas en {organizationTotals.Todas}{" "}
                organizaciones
              </span>
            </p>
          </div>
        </div>

        <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
          <label className="es-label" htmlFor="bo-people-search">
            Nombre o correo
          </label>
          <div className="es-input-group" style={{ maxWidth: 520 }}>
            <EsIcon name="search" />
            <input
              id="bo-people-search"
              className="es-input es-input--lg"
              type="search"
              value={q}
              onChange={(e) => search(e.target.value)}
              placeholder="Nombre o correo"
              aria-describedby="bo-res"
            />
          </div>
          <span
            className="body-sm"
            id="bo-res"
            role="status"
            style={{ color: "var(--ink-tertiary)" }}
          >
            {resumen}
          </span>
        </div>

        {match.length > 0 ? (
          <div className="es-table-wrap" style={{ overflowX: "auto" }}>
            <table className="es-table" style={{ minWidth: 640 }}>
              <caption className="es-sr-only">Personas del directorio</caption>
              <thead>
                <tr>
                  <th scope="col">Persona</th>
                  <th scope="col">Organizaciones</th>
                  <th scope="col">Estado</th>
                  <th scope="col">Último acceso</th>
                </tr>
              </thead>
              <tbody>
                {match.map((p) => (
                  <tr
                    key={p.id}
                    data-person={p.id}
                    className={p.id === cur?.id ? "is-selected" : ""}
                    onClick={() => pick(p.id)}
                    style={{ cursor: "pointer" }}
                  >
                    <td style={{ height: 60 }}>
                      <div
                        style={{
                          display: "flex",
                          alignItems: "center",
                          gap: 10,
                          minWidth: 0,
                        }}
                      >
                        <Avatar person={p} />
                        <div
                          className="es-cell-title"
                          style={{ maxWidth: 240 }}
                        >
                          <button
                            className="es-row-link es-cell-title__main"
                            type="button"
                            style={{ display: "block" }}
                            aria-current={p.id === cur?.id ? "true" : undefined}
                            onClick={(e) => {
                              e.stopPropagation();
                              pick(p.id);
                            }}
                          >
                            {mark(partir(p.name || p.email, needle))}
                          </button>
                          <span className="es-cell-title__sub">
                            <span>
                              {p.name
                                ? mark(partir(p.email, needle), 600)
                                : "Sin nombre todavía"}
                            </span>
                          </span>
                        </div>
                      </div>
                    </td>
                    <td>
                      <div
                        style={{
                          display: "flex",
                          flexDirection: "column",
                          gap: 2,
                          padding: "8px 0",
                        }}
                      >
                        {p.orgs.map((o) => (
                          <span
                            key={o.orgId}
                            style={{
                              fontSize: 13,
                              lineHeight: "18px",
                              whiteSpace: "nowrap",
                            }}
                          >
                            {o.name}{" "}
                            <span style={{ color: "var(--ink-tertiary)" }}>
                              {o.role}
                            </span>
                          </span>
                        ))}
                      </div>
                    </td>
                    <td>
                      <span className={personPill[p.status]}>{p.status}</span>
                    </td>
                    <td>
                      <span
                        className="body-sm"
                        style={{
                          color: "var(--ink-secondary)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {p.last}
                      </span>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="es-table-wrap">
            <div className="es-empty">
              <span className="es-empty__icon">
                <EsIcon name="search" size="lg" />
              </span>
              <span className="es-empty__title">Nadie coincide con «{q}»</span>
              <span className="es-empty__text body-sm">
                Prueba con el correo completo o busca primero la organización.
              </span>
              <Link
                className="es-btn es-btn--sm"
                to="/organizations"
                style={{ marginTop: 8 }}
              >
                Ir a Organizaciones
              </Link>
            </div>
          </div>
        )}
      </main>

      {cur && <div className="pane-scrim" onClick={closePane}></div>}
      {cur && (
        <aside
          className="es-drawer pane is-open"
          aria-label={modalPane ? undefined : "Detalle de la persona"}
          aria-labelledby={modalPane ? "bo-person-pane-title" : undefined}
          role={modalPane ? "dialog" : undefined}
          aria-modal={modalPane || undefined}
          onKeyDown={onPaneKeyDown}
        >
          <div className="es-drawer__head">
            <Avatar person={cur} large />
            <div
              style={{
                display: "flex",
                flexGrow: 1,
                flexDirection: "column",
                gap: 4,
                minWidth: 0,
              }}
            >
              <h2
                ref={paneTitleRef}
                id="bo-person-pane-title"
                tabIndex={-1}
                className="title-section"
                style={{ margin: 0, overflowWrap: "anywhere" }}
              >
                {cur.name || cur.email}
              </h2>
              <span
                className="body-sm"
                style={{
                  color: "var(--ink-secondary)",
                  overflowWrap: "anywhere",
                }}
              >
                {cur.name ? cur.email : "Sin nombre todavía"}
              </span>
              <span style={{ paddingTop: 4 }}>
                <span className={personPill[cur.status]}>{cur.status}</span>
              </span>
            </div>
            <button
              className="es-btn es-btn--ghost es-btn--sm es-btn--icon bo-close"
              type="button"
              aria-label="Cerrar detalle"
              onClick={closePane}
            >
              <EsIcon name="close" />
            </button>
          </div>
          <div className="es-drawer__body">
            {cur.alert && (
              <div className={ALERT[cur.alert.tone]}>
                <EsIcon
                  name={cur.alert.tone === "success" ? "check" : "alert"}
                />
                <div className="es-alert__body">
                  <span className="es-alert__title">{cur.alert.title}</span>
                  <span className="es-alert__text">{cur.alert.text}</span>
                </div>
              </div>
            )}

            <section
              aria-labelledby="bo-acceso"
              style={{ display: "flex", flexDirection: "column", gap: 10 }}
            >
              <h3
                className="label"
                id="bo-acceso"
                style={{ margin: 0, color: "var(--ink-secondary)" }}
              >
                Acceso
              </h3>
              <dl className="bo-dl">
                <dt>Alta</dt>
                <dd>{cur.joined}</dd>
                <dt>Último acceso</dt>
                <dd>{cur.last}</dd>
                {cur.mfa && (
                  <>
                    <dt>Verificación en dos pasos</dt>
                    <dd>
                      {detailError ? (
                        <>
                          No disponible. {detailError.detail}{" "}
                          <button
                            className="es-btn es-btn--sm"
                            type="button"
                            onClick={() => void backofficeConsumer.retry(detailKey)}
                          >
                            Reintentar
                          </button>
                        </>
                      ) : (
                        cur.mfa
                      )}
                    </dd>
                  </>
                )}
              </dl>
            </section>

            <section
              aria-labelledby="bo-orgs"
              style={{ display: "flex", flexDirection: "column", gap: 10 }}
            >
              <h3
                className="label"
                id="bo-orgs"
                style={{ margin: 0, color: "var(--ink-secondary)" }}
              >
                Organizaciones y permisos
              </h3>
              {cur.orgs.map((o) => (
                <div className="bo-org" key={o.orgId}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "space-between",
                      gap: 12,
                    }}
                  >
                    <Link
                      className="es-link"
                      to={`/organizations/${o.orgId}`}
                      style={{ fontSize: 14 }}
                    >
                      {o.name}
                    </Link>
                    <span className="body-strong" style={{ fontSize: 13 }}>
                      {o.role}
                    </span>
                  </div>
                  {o.warehouses.map((w) => (
                    <div className="bo-whrow" key={w.code}>
                      <span>
                        <span className={`es-wh es-wh--${w.tone}`}>
                          {w.code}
                        </span>
                      </span>
                      <span
                        style={{
                          color:
                            w.role === "Sin acceso"
                              ? "var(--ink-tertiary)"
                              : "var(--ink)",
                        }}
                      >
                        {w.role}
                      </span>
                    </div>
                  ))}
                  {o.note !== "" && (
                    <span
                      className="caption"
                      style={{ color: "var(--ink-tertiary)" }}
                    >
                      {o.note}
                    </span>
                  )}
                </div>
              ))}
            </section>
          </div>
          {can("personAccess") && (
          <div className="es-drawer__foot">
            <div
              style={{ position: "relative", marginRight: "auto" }}
              ref={menuRef}
            >
              <button
                ref={adminRef}
                className="es-btn"
                type="button"
                aria-expanded={menuOpen}
                aria-controls={menuOpen ? "bo-admin-menu" : undefined}
                onClick={() => {
                  setToast("");
                  setMenuOpen(!menuOpen);
                }}
              >
                Administrar
              </button>
              {menuOpen && (
                <div
                  className="es-menu"
                  id="bo-admin-menu"
                  role="group"
                  aria-label="Administrar"
                  style={{
                    position: "absolute",
                    left: 0,
                    bottom: 44,
                    width: "min(320px, calc(100vw - 32px))",
                    zIndex: 40,
                  }}
                >
                  <div className="es-menu__label" aria-hidden="true">
                    Acciones del equipo de Estiba
                  </div>
                  {MENU.filter((m) => m.shown(cur)).map((m) => {
                    const why = personActionBlocked(cur, m.kind);
                    return (
                      <div key={m.kind}>
                        {(m.kind === "block" || m.kind === "unblock") && (
                          <div className="es-menu__sep" aria-hidden="true" />
                        )}
                        <button
                          className={`es-menu__item${m.kind === "block" ? " es-menu__item--danger" : ""}`}
                          type="button"
                          aria-disabled={why ? true : undefined}
                          aria-describedby={
                            why ? `bo-why-${m.kind}` : undefined
                          }
                          onClick={() => {
                            if (!why) ask(m.kind);
                          }}
                        >
                          <EsIcon name={m.icon} />
                          {m.label}
                        </button>
                        {why && (
                          <span
                            className="es-hint"
                            id={`bo-why-${m.kind}`}
                            style={{ padding: "0 12px 8px" }}
                          >
                            {why}
                          </span>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
            <button
              className={
                cur.action.primary ? "es-btn es-btn--primary" : "es-btn"
              }
              type="button"
              onClick={() => ask(cur.action.kind)}
            >
              {cur.action.label}
            </button>
          </div>
          )}
        </aside>
      )}

      {cur && dlg && (
        <PersonActionDialog
          key={`${cur.id}-${dlg}`}
          person={cur}
          kind={dlg}
          onClose={closeDialog}
          onDone={(message) => {
            closeDialog();
            setToast(message);
          }}
        />
      )}
      <EsToast message={toast} icon="check" onClose={() => setToast("")} />
    </div>
  );
}
