import { useState } from "react";
import { Link } from "react-router-dom";
import { EsStatMore } from "../components/es";
import { EsIcon } from "../components/icons";
import type { EsIconName } from "../components/icons";
import { initials } from "../components/helpers";
import { useBackoffice } from "../consumers/backoffice";
import { splitAlerts } from "../consumers/filters";
import { isFailing } from "../consumers/status";
import type { DashboardFixture } from "../types";
import "./Dashboard.css";

const toneColor = {
  danger: "var(--danger)",
  warning: "var(--warning)",
  primary: "var(--primary)",
} as const;

const ALERT_LIMIT = 7;

const buildKpis = (
  failed: number,
  totals: Record<string, number>,
  dashboard: DashboardFixture,
): {
  to: string;
  label: string;
  value: number;
  meta: string;
  icon?: EsIconName;
  tone?: "warning" | "danger";
}[] => [
  {
    to: "/organizations?status=Activa",
    label: "Organizaciones activas",
    value: totals.Activa,
    meta: dashboard.kpiNotes.active,
    icon: "trending-up",
  },
  {
    to: "/organizations?status=En+prueba",
    label: "En prueba",
    value: totals["En prueba"],
    meta: dashboard.kpiNotes.trials,
    icon: "warning",
    tone: "warning",
  },
  {
    to: "/billing",
    label: "Cobros fallidos",
    value: failed,
    meta: dashboard.kpiNotes.failed,
    icon: "alert",
    tone: "danger",
  },
  {
    to: "/organizations?near=1",
    label: "Cerca del límite del plan",
    value: dashboard.nearLimit,
    meta: dashboard.kpiNotes.nearLimit,
  },
];

export function Dashboard() {
  const {
    dashboard,
    organizationTotals,
    organizations,
    invoices,
    teamActions,
    support,
  } = useBackoffice();
  const session = support.session;
  const sessionOrg = organizations.find((o) => o.id === session.orgId);
  const attention = [
    ...dashboard.attention,
    ...(sessionOrg
      ? [
          {
            icon: "eye" as const,
            tone: "staff" as const,
            title: `Tienes una sesión de soporte abierta en ${sessionOrg.name}`,
            detail: `En solo lectura, como ${session.person}. Quedan ${session.minutes} min.`,
            cta: "Volver a la sesión",
            to: "/support-preview",
          },
        ]
      : []),
  ];
  const [showAll, setShowAll] = useState(false);
  const { visible, extra } = splitAlerts(attention, ALERT_LIMIT);
  const alertRows = showAll ? attention : visible;
  const kpis = buildKpis(
    invoices.filter(isFailing).length,
    organizationTotals,
    dashboard,
  );

  return (
    <main
      id="main"
      tabIndex={-1}
      className="page-dashboard"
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
          <h1 className="es-page-title">Inicio</h1>
          <p className="es-page-sub">
            <span>{dashboard.dateLabel}</span>
            <span style={{ color: "var(--ink-tertiary)" }}>
              {dashboard.updatedLabel}
            </span>
          </p>
        </div>
      </div>

      <section className="kpis" aria-label="Indicadores de la plataforma">
        {kpis.map((kpi) => (
          <Link key={kpi.label} className="es-stat" to={kpi.to}>
            <span className="es-stat__label">{kpi.label}</span>
            <span className="es-stat__value">{kpi.value}</span>
            <span
              className={`es-stat__meta ${kpi.tone ? `es-stat__meta--${kpi.tone}` : ""}`.trim()}
            >
              {kpi.icon && <EsIcon name={kpi.icon} size="sm" />}
              {kpi.meta}
            </span>
            <EsStatMore />
          </Link>
        ))}
      </section>

      <div className="split">
        <section className="es-card" aria-labelledby="t-atencion">
          <div className="es-card__head">
            <h2 className="es-card__title" id="t-atencion">
              Requiere atención{" "}
              <span className="es-count es-count--danger">
                {attention.length}
                <span className="es-sr-only">
                  {attention.length === 1 ? " alerta" : " alertas"}
                </span>
              </span>
            </h2>
          </div>
          <ul
            className="bo-list"
            style={{ margin: 0, padding: 0, listStyle: "none" }}
          >
            {alertRows.map((item) => (
              <li className="bo-item" key={item.title}>
                {item.tone === "staff" ? (
                  <span className="bo-staffdot" aria-hidden="true">
                    <EsIcon name={item.icon} />
                  </span>
                ) : (
                  <EsIcon
                    name={item.icon}
                    style={{ marginTop: 2, color: toneColor[item.tone] }}
                  />
                )}
                <div className="bo-item__body">
                  <span className="body-strong">{item.title}</span>
                  <span
                    className="body-sm"
                    style={{ color: "var(--ink-secondary)" }}
                  >
                    {item.detail}
                  </span>
                </div>
                <Link
                  className="es-btn es-btn--sm bo-item__link"
                  to={item.to}
                  aria-label={`${item.cta}: ${item.title}`}
                >
                  {item.cta}
                </Link>
              </li>
            ))}
          </ul>
          {extra > 0 && (
            <div
              className="es-card__foot"
              style={{
                display: "flex",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 12,
              }}
            >
              <span
                className="caption"
                style={{ color: "var(--ink-tertiary)" }}
              >
                {showAll
                  ? "Mostrando todas las alertas"
                  : `Hay ${extra} ${extra === 1 ? "alerta más" : "alertas más"}`}
              </span>
              <button
                type="button"
                className="es-link"
                style={{
                  fontSize: 13,
                  background: "none",
                  border: 0,
                  padding: 0,
                  font: "inherit",
                }}
                onClick={() => setShowAll((v) => !v)}
              >
                {showAll ? "Ver menos alertas" : "Ver todas las alertas"}
              </button>
            </div>
          )}
        </section>

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 24,
            minWidth: 0,
          }}
        >
          <section
            className="es-card"
            aria-labelledby="t-demos"
            style={{ overflow: "hidden" }}
          >
            <div className="es-card__head">
              <h2 className="es-card__title" id="t-demos">
                Demos activas
              </h2>
              <Link
                className="es-link"
                to="/organizations?status=En+prueba"
                style={{ fontSize: 13 }}
              >
                Ver las {organizationTotals["En prueba"]}
                <span className="es-sr-only"> demos activas</span>
              </Link>
            </div>
            <div style={{ overflowX: "auto" }}>
              <table
                className="es-table es-table--compact"
                style={{ minWidth: 440 }}
              >
                <caption className="es-sr-only">Demos activas</caption>
                <thead>
                  <tr>
                    <th scope="col">Organización</th>
                    <th scope="col">Termina</th>
                    <th scope="col">Puesta en marcha</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboard.trials.map((trial) => {
                    const trialOrg = organizations.find(
                      (o) => o.id === trial.orgId,
                    );
                    return (
                      <tr key={trial.orgId} className="bo-trial">
                        <td style={{ height: 48 }}>
                          <div className="es-cell-title">
                            <Link
                              className="es-row-link es-cell-title__main bo-trial__link"
                              to={`/organizations/${trial.orgId}`}
                              aria-label={`Ver la demo de ${trialOrg?.name}`}
                            >
                              {trialOrg?.name}
                            </Link>
                            <span className="es-cell-title__sub">
                              {trialOrg?.plan}
                            </span>
                          </div>
                        </td>
                        <td
                          className="es-num"
                          style={{ textAlign: "left", whiteSpace: "nowrap" }}
                        >
                          {trial.ends}
                        </td>
                        <td>
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                            }}
                            role="img"
                            aria-label={`Puesta en marcha: ${trial.steps} de 4 pasos`}
                          >
                            <span className="bo-steps" aria-hidden="true">
                              {[0, 1, 2, 3].map((i) => (
                                <span
                                  key={i}
                                  className={i < trial.steps ? "is-done" : ""}
                                />
                              ))}
                            </span>
                            <span
                              className="body-sm es-num"
                              style={{
                                color: "var(--ink-secondary)",
                                whiteSpace: "nowrap",
                              }}
                            >
                              {trial.steps} de 4
                            </span>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="es-card__foot">
              <span
                className="caption"
                style={{ color: "var(--ink-tertiary)" }}
              >
                Pasos: almacén creado, artículos importados, equipo invitado y
                primer movimiento.
              </span>
            </div>
          </section>

          <section className="es-card" aria-labelledby="t-equipo">
            <div className="es-card__head">
              <h2 className="es-card__title" id="t-equipo">
                Últimas acciones del equipo
              </h2>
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
              {teamActions.map((entry, n) => (
                <li key={`${n}-${entry.name}-${entry.action}`} className="bo-action">
                  <span className="es-avatar es-avatar--sm" aria-hidden="true">
                    {initials(entry.name)}
                  </span>
                  <div
                    style={{
                      display: "flex",
                      flexDirection: "column",
                      gap: 2,
                      minWidth: 0,
                    }}
                  >
                    <span className="body-sm">
                      <Link
                        className="bo-action__link"
                        to={`/audit?q=${encodeURIComponent(entry.auditQuery)}`}
                        aria-label={`Ver en Auditoría: ${entry.name} ${entry.action}`}
                      >
                        <strong>{entry.name}</strong>
                      </Link>{" "}
                      {entry.action}
                    </span>
                    <span
                      className="caption"
                      style={{ color: "var(--ink-tertiary)" }}
                    >
                      {entry.meta}
                    </span>
                  </div>
                </li>
              ))}
            </ul>
            <div className="es-card__foot">
              <Link className="es-link" to="/audit" style={{ fontSize: 13 }}>
                Ver auditoría
              </Link>
            </div>
          </section>
        </div>
      </div>
    </main>
  );
}
