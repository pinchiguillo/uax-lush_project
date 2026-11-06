import { useRef, useState } from "react";
import type { MouseEvent } from "react";
import { Link, useLocation } from "react-router-dom";
import { initials, useCtrlK, usePopover, useShellTop } from "../components/helpers";
import { EsBrandMark, EsIcon } from "../components/icons";
import type { EsIconName } from "../components/icons";
import { EsNotice } from "../components/es";
import { useBackoffice } from "../consumers/backoffice";
import { normalizeSearch } from "../consumers/filters";
import type { ActivityPart } from "../types";
import type { SupportCounts, SupportWarehouse } from "../types/support";

type ClientOrg = { id: string; name: string; role: string; warehouses: number };
import "./SupportSession.css";

const READ_ONLY = "Solo lectura durante la sesión de soporte";

const inert = (e: MouseEvent) => e.preventDefault();

type SideItem = {
  key: string;
  icon: EsIconName;
  label: string;
  count?: number;
  danger?: boolean;
  title?: string;
};

function SideLink({ item, active }: { item: SideItem; active: boolean }) {
  return (
    <a
      className={`es-nav__item ${active ? "is-active" : ""}`.trim()}
      href="#"
      aria-current={active ? "page" : undefined}
      title={item.title}
      onClick={inert}
    >
      <EsIcon name={item.icon} />
      {item.label}
      {item.count !== undefined && (
        <span className={`es-count ${item.danger ? "es-count--danger" : ""}`.trim()}>
          {item.count}
        </span>
      )}
    </a>
  );
}

const plural = (n: number) => `${n} ${n === 1 ? "almacén" : "almacenes"}`;

const whName = (w: SupportWarehouse) => `${w.name}, ${w.city}`;

function ClientTopBar({
  person,
  orgId,
  orgName,
  orgs,
  warehouses,
  unread,
}: {
  person: string;
  orgId: string;
  orgName: string;
  orgs: ClientOrg[];
  warehouses: SupportWarehouse[];
  unread: number;
}) {
  const searchInput = useRef<HTMLInputElement>(null);
  useCtrlK(() => searchInput.current?.focus());
  const { open, setOpen, ref } = usePopover();
  const [kind, setKind] = useState<"org" | "wh">("org");
  const menu = open ? kind : null;
  const [current, setCurrent] = useState("");
  const [notice, setNotice] = useState("");
  const [query, setQuery] = useState("");
  const needle = normalizeSearch(query);
  const shown = warehouses.filter((w) =>
    normalizeSearch(`${w.code} ${whName(w)}`).includes(needle),
  );
  const showAll = normalizeSearch("Todos los almacenes").includes(needle);
  const cur = warehouses.find((w) => w.code === current);

  const toggle = (m: "org" | "wh") => {
    setQuery("");
    setKind(m);
    setOpen(menu !== m);
  };
  const pick = (code: string) => {
    setCurrent(code);
    setOpen(false);
  };
  const check = <EsIcon name="check" className="es-menu__check" />;
  const stack = <EsIcon name="layers" />;

  return (
    <div
      ref={ref}
      className="page-support-chrome"
      style={{ position: "relative", fontFamily: "var(--font-sans)", color: "var(--ink)" }}
    >
      <header
        className="es-topbar"
        style={{ "--wh": cur ? `var(--wh-${cur.tone})` : "transparent", gap: 12 } as React.CSSProperties}
      >
        <span className="es-topbar__stripe" aria-hidden="true" />
        <a
          className="es-brand"
          href="#"
          aria-label="Estiba, ir al panel"
          style={{ padding: 4, borderRadius: 8 }}
          onClick={inert}
        >
          <EsBrandMark />
        </a>
        <nav className="es-ctx" aria-label="Contexto de trabajo">
          <button
            className="es-switcher"
            type="button"
            aria-haspopup="menu"
            aria-expanded={menu === "org"}
            onClick={() => toggle("org")}
          >
            <span className="es-avatar es-avatar--org es-avatar--sm">{initials(orgName)}</span>
            <span className="es-switcher__label tb-orgname">{orgName}</span>
            <EsIcon name="chevrons" className="es-switcher__chev" />
          </button>
          <span className="es-ctx__sep" aria-hidden="true">/</span>
          <button
            className="es-switcher"
            type="button"
            aria-haspopup="menu"
            aria-expanded={menu === "wh"}
            onClick={() => toggle("wh")}
          >
            {cur ? (
              <>
                <span className={`es-wh es-wh--${cur.tone} es-wh--plain`}>{cur.code}</span>
                <span className="es-switcher__label">{cur.name}</span>
              </>
            ) : (
              <>
                {stack}
                <span className="es-switcher__label">Todos los almacenes</span>
              </>
            )}
            <EsIcon name="chevrons" className="es-switcher__chev" />
          </button>
        </nav>
        <div style={{ flexGrow: 1 }} />
        <div className="es-input-group es-input-group--end tb-search" style={{ width: 360 }}>
          <EsIcon name="search" />
          <input
            ref={searchInput}
            className="es-input es-input--sm"
            placeholder="Buscar artículo, ubicación o pedido"
            aria-label="Buscar en Estiba"
          />
          <span className="es-input-group__end">
            <span className="es-kbd">Ctrl K</span>
          </span>
        </div>
        <button
          className="es-btn es-btn--ghost es-btn--icon tb-help"
          type="button"
          aria-label="Ayuda"
          onClick={() => setNotice(READ_ONLY)}
        >
          <EsIcon name="help" />
        </button>
        <button
          className="es-btn es-btn--ghost es-btn--icon"
          type="button"
          aria-label={`Avisos, ${unread} sin leer`}
          style={{ position: "relative" }}
          onClick={() => setNotice(READ_ONLY)}
        >
          <EsIcon name="bell" />
          <span
            style={{
              position: "absolute",
              top: 7,
              right: 8,
              width: 8,
              height: 8,
              borderRadius: 999,
              background: "var(--danger-solid)",
              boxShadow: "0 0 0 2px var(--bg-surface)",
            }}
          />
        </button>
        <button
          className="es-btn es-btn--ghost"
          type="button"
          aria-label={`Tu cuenta: ${person}`}
          style={{ padding: "0 4px" }}
          onClick={() => setNotice(READ_ONLY)}
        >
          <span className="es-avatar">{initials(person)}</span>
        </button>
      </header>
      {menu === "org" && (
        <div
          className="es-menu"
          role="menu"
          aria-label="Cambiar de organización"
          style={{ position: "absolute", left: 56, top: 60, width: 320, zIndex: 40 }}
        >
          <div className="es-menu__label">Tus organizaciones</div>
          {orgs.map((o) => (
            <button
              key={o.id}
              className="es-menu__item"
              role="menuitemradio"
              aria-checked={o.id === orgId}
              type="button"
              onClick={() => setOpen(false)}
            >
              <span className="es-avatar es-avatar--org">{initials(o.name)}</span>
              <span className="es-menu__main">
                <span>{o.name}</span>
                <span className="es-menu__sub">{`${o.role} · ${plural(o.warehouses)}`}</span>
              </span>
              {o.id === orgId && check}
            </button>
          ))}
          <div className="es-menu__sep" />
          <a className="es-menu__item" role="menuitem" href="#" onClick={(e) => { inert(e); setOpen(false); }}>
            <EsIcon name="organization" />
            <span className="es-menu__main">Ver todas las organizaciones</span>
            <span className="es-kbd es-menu__kbd">Ctrl ⇧ O</span>
          </a>
        </div>
      )}
      {menu === "wh" && (
        <div
          className="es-menu"
          role="menu"
          aria-label="Cambiar de almacén"
          style={{ position: "absolute", left: 276, top: 60, width: 380, zIndex: 40 }}
        >
          <div className="es-input-group es-menu__search">
            <EsIcon name="search" />
            <input
              className="es-input es-input--sm"
              placeholder="Buscar almacén"
              aria-label="Buscar almacén"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          {showAll && (
            <>
            <button
              className="es-menu__item"
              role="menuitemradio"
              aria-checked={!cur}
              type="button"
              onClick={() => pick("")}
            >
              {stack}
              <span className="es-menu__main">
                <span>Todos los almacenes</span>
                <span className="es-menu__sub">Vista consolidada para comparar y consultar</span>
              </span>
              {!cur && check}
            </button>
            </>
          )}
          <div className="es-menu__sep" />
          <div className="es-menu__label">Almacenes de {orgName}</div>
          {shown.map((w) => (
            <button
              key={w.code}
              className="es-menu__item"
              role="menuitemradio"
              aria-checked={w.code === current}
              type="button"
              onClick={() => pick(w.code)}
            >
              <span className={`es-wh es-wh--${w.tone}`}>{w.code}</span>
              <span className="es-menu__main">
                <span>{whName(w)}</span>
                <span className="es-menu__sub">{`${w.role} · Ocupación ${w.occupancy} %`}</span>
              </span>
              {w.code === current && check}
            </button>
          ))}
          {!showAll && shown.length === 0 && (
            <div className="es-menu__label">Ningún almacén coincide</div>
          )}
          <div className="es-menu__sep" />
          <a className="es-menu__item" role="menuitem" href="#" onClick={(e) => { inert(e); setOpen(false); }}>
            <EsIcon name="settings" />
            <span className="es-menu__main">Gestionar almacenes</span>
            <span className="es-kbd es-menu__kbd">Ctrl ⇧ A</span>
          </a>
        </div>
      )}
      <EsNotice notice={notice} title="Solo lectura" onClose={() => setNotice("")} />
    </div>
  );
}

function ClientSidebar({ counts }: { counts: SupportCounts }) {
  const n = counts;
  const main: (SideItem | string)[] = [
    { key: "panel", icon: "dashboard", label: "Panel" },
    "Stock",
    { key: "inventario", icon: "inventory", label: "Inventario" },
    { key: "movimientos", icon: "movements", label: "Movimientos" },
    { key: "lotes", icon: "calendar-clock", label: "Lotes y caducidad", count: n.lotes },
    { key: "mapa", icon: "map", label: "Mapa del almacén" },
    "Operaciones",
    { key: "recepciones", icon: "receipts", label: "Recepciones", count: n.recepciones },
    { key: "expediciones", icon: "shipments", label: "Expediciones", count: n.retraso, danger: true, title: "Expediciones con retraso" },
    { key: "traspasos", icon: "transfer", label: "Traspasos", count: n.traspasos },
    { key: "recuentos", icon: "counts", label: "Recuentos", count: n.recuentos },
  ];
  const secondary: SideItem[] = [
    { key: "informes", icon: "reports", label: "Informes" },
    { key: "ajustes", icon: "settings", label: "Configuración" },
  ];
  return (
    <aside className="es-sidebar">
      <nav className="es-nav" aria-label="Principal" style={{ paddingTop: 12 }}>
        {main.map((item) =>
          typeof item === "string" ? (
            <div key={item} className="es-nav__group">{item}</div>
          ) : (
            <SideLink key={item.key} item={item} active={item.key === "panel"} />
          ),
        )}
      </nav>
      <div style={{ flexGrow: 1 }} />
      <nav
        className="es-nav"
        aria-label="Secundaria"
        style={{ paddingTop: 8, paddingBottom: 12, borderTop: "1px solid var(--line)" }}
      >
        {secondary.map((item) => (
          <SideLink key={item.key} item={item} active={false} />
        ))}
      </nav>
    </aside>
  );
}

function Warn({ tone }: { tone: "danger" | "warning" }) {
  return (
    <EsIcon
      name={tone === "danger" ? "alert" : "warning"}
      style={{ marginTop: 2, color: `var(--${tone})` }}
    />
  );
}

function Parts({ parts, plain }: { parts: ActivityPart[]; plain?: boolean }) {
  const mod = plain ? " es-code--plain" : "";
  const whMod = plain ? " es-wh--plain" : "";
  return (
    <>
      {parts.map((part, i) => {
        if (typeof part === "string") return part;
        if ("code" in part)
          return (
            <span key={i} className={`es-code${mod}`}>
              {part.code}
            </span>
          );
        return (
          <span key={i} className={`es-wh es-wh--${part.tone}${whMod}`}>
            {part.warehouse}
          </span>
        );
      })}
    </>
  );
}

export function SupportSession() {
  const location = useLocation();
  const state = (location.state ?? {}) as {
    person?: string;
    minutes?: number;
    orgId?: string;
  };
  const { support, organizations, organizationProfiles, people } = useBackoffice();
  const { session, client } = support;
  const person = state.person || session.person;
  const minutes = state.minutes ?? session.minutes;
  const orgId = state.orgId || session.orgId;
  const orgName = organizations.find((o) => o.id === orgId)?.name ?? "";
  const personRec = people.find((p) => p.name === person);
  const personOrg = personRec?.orgs.find((o) => o.orgId === orgId);
  const warehouses: SupportWarehouse[] = (organizationProfiles[orgId]?.warehouses ?? []).map((w) => ({
    code: w.code,
    tone: w.tone,
    name: w.name,
    city: w.city,
    occupancy: w.occupancy,
    role:
      personOrg?.warehouses.find((x) => x.code === w.code)?.role ??
      client.warehouseRoles[w.code] ??
      "",
  }));
  const orgs: ClientOrg[] = (
    personRec
      ? personRec.orgs.map((o) => ({ orgId: o.orgId, role: o.role }))
      : client.orgs
  ).map((o) => {
    const rec = organizations.find((x) => x.id === o.orgId);
    return { id: o.orgId, name: rec?.name ?? "", role: o.role, warehouses: rec?.warehouses ?? 0 };
  });
  const late = client.counts.retraso;
  const above = warehouses.filter((w) => w.occupancy > client.panel.occupancyAlert).length;
  const avg = warehouses.length
    ? Math.round(warehouses.reduce((t, w) => t + w.occupancy, 0) / warehouses.length)
    : 0;
  const kpis = client.kpis.map((k) =>
    k.key === "occupancy"
      ? { ...k, value: String(avg), meta: `${plural(above)} por encima del ${client.panel.occupancyAlert} %` }
      : k.key === "late"
        ? { ...k, meta: `${late} con retraso` }
        : k,
  );
  const [notice, setNotice] = useState("");
  const topRef = useShellTop();

  return (
    <div className="shell">
      <div className="shell-top" ref={topRef}>
        <div className="es-staffbar" role="region" aria-label="Sesión de soporte">
          <EsIcon name="eye" />
          <span className="es-staffbar__text">
            <span>
              Sesión de soporte en <strong>{orgName}</strong>: ves la aplicación como {person}
            </span>
            <span className="es-staffbar__tag">Solo lectura</span>
          </span>
          <span className="es-staffbar__timer">Quedan {minutes} min</span>
          <Link className="es-btn es-btn--sm" to={`/organizations/${orgId}`}>
            Terminar sesión
          </Link>
        </div>
        <ClientTopBar
          person={person}
          orgId={orgId}
          orgName={orgName}
          orgs={orgs}
          warehouses={warehouses}
          unread={client.panel.unread}
        />
      </div>
      <div className="shell-side">
        <ClientSidebar counts={client.counts} />
      </div>
      <main
        id="main"
        className="page-support"
        style={{
          display: "flex",
          flexDirection: "column",
          gap: 24,
          minWidth: 0,
          padding: "24px 24px 40px",
        }}
      >
        <div className="es-page-head">
          <div>
            <h1 className="es-page-title">Panel</h1>
            <p className="es-page-sub">
              <EsIcon name="layers" size="sm" />
              <span>Vista consolidada de los {warehouses.length} almacenes, {client.panel.date}</span>
              <span style={{ color: "var(--ink-tertiary)" }}>{client.panel.updated}</span>
            </p>
          </div>
          <div className="es-toolbar">
            <button
              className="es-btn"
              type="button"
              onClick={() =>
                setNotice("La exportación del panel del cliente todavía no está conectada.")
              }
            >
              <EsIcon name="download" />
              Exportar
            </button>
          </div>
        </div>

        <section className="kpis" aria-label="Indicadores de hoy">
          {kpis.map((k) => (
            <div className="es-stat" key={k.label}>
              <span className="es-stat__label">{k.label}</span>
              <span className="es-stat__value">
                {k.value}
                {k.unit && <span className="es-stat__unit">{k.unit}</span>}
              </span>
              <span className={`es-stat__meta${k.tone ? ` es-stat__meta--${k.tone}` : ""}`}>
                <EsIcon name={k.icon} size="sm" />{k.meta}
              </span>
            </div>
          ))}
        </section>

        <div className="split">
          <section className="es-card" aria-labelledby="t-att">
            <div className="es-card__head">
              <h2 className="es-card__title" id="t-att">
                Requiere atención<span className="es-count es-count--danger">{client.attention.length}</span>
              </h2>
            </div>
            <ul style={{ margin: 0, padding: 0, listStyle: "none" }}>
              {client.attention.map((a) => (
                <li className="att" key={a.action}>
                  {a.tone === "transit" ? (
                    <EsIcon name="transfer" style={{ marginTop: 2, color: "var(--transit)" }} />
                  ) : (
                    <Warn tone={a.tone} />
                  )}
                  <div className="att__body">
                    <span
                      style={{
                        display: "flex",
                        flexWrap: "wrap",
                        alignItems: "center",
                        gap: a.tone === "transit" ? 6 : 8,
                        fontWeight: 600,
                      }}
                    >
                      <Parts parts={a.late ? [`${late} expediciones con retraso`] : a.title} />
                      {a.route && (
                        <>
                          <Parts parts={[a.route[0]]} />
                          <EsIcon name="arrow-right" size="sm" style={{ color: "var(--ink-tertiary)" }} />
                          <Parts parts={[a.route[1]]} />
                        </>
                      )}
                    </span>
                    <span className="body-sm" style={{ color: "var(--ink-secondary)" }}>
                      {a.text}
                    </span>
                  </div>
                  {a.readOnly ? (
                    <span className="ro">
                      <button
                        className="es-btn es-btn--sm"
                        type="button"
                        aria-disabled="true"
                        aria-describedby="tip-ro"
                      >
                        {a.action}
                      </button>
                      <span className="es-tooltip" role="tooltip" id="tip-ro">
                        {READ_ONLY}
                      </span>
                    </span>
                  ) : (
                    <a className="es-btn es-btn--sm" href="#" onClick={inert}>
                      {a.action}
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </section>

          <section className="es-card" aria-labelledby="t-act">
            <div className="es-card__head">
              <h2 className="es-card__title" id="t-act">Actividad reciente</h2>
            </div>
            <ul
              style={{
                display: "flex",
                flexDirection: "column",
                margin: 0,
                padding: "6px 0",
                listStyle: "none",
              }}
            >
              {client.activity.map((a) => (
                <li key={a.meta} style={{ display: "flex", gap: 12, padding: "10px 16px" }}>
                  {a.staffIcon ? (
                    <span className="bo-staffdot" aria-hidden="true">
                      <EsIcon name={a.staffIcon} />
                    </span>
                  ) : (
                    <span className="es-avatar es-avatar--sm" aria-hidden="true">
                      {initials(a.who)}
                    </span>
                  )}
                  <div style={{ display: "flex", flexDirection: "column", gap: 2, minWidth: 0 }}>
                    <span className="body-sm">
                      <strong>{a.who}</strong>
                      <Parts parts={a.asSession ? [...a.text, person] : a.text} plain />
                    </span>
                    <span className="caption" style={{ color: "var(--ink-tertiary)" }}>
                      {a.meta}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            <div className="es-card__foot">
              <a className="es-link" href="#" style={{ fontSize: 13 }} onClick={inert}>
                Ver todos los movimientos
              </a>
            </div>
          </section>
        </div>
      </main>
      <EsNotice
        notice={notice}
        title="Pendiente de conexión"
        onClose={() => setNotice("")}
      />
    </div>
  );
}
