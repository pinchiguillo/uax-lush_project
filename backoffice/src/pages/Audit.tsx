import { useEffect, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Link } from "react-router-dom";
import { EsIcon } from "../components/icons";
import { EsNotice, EsSegmented, FilterChip, ExportAction } from "../components/es";
import { initials, useDebouncedAnnouncement } from "../components/helpers";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import { filterAuditEvents } from "../consumers/filters";
import "./Audit.css";

const periods = [
  { age: 1, label: "Hoy" },
  { age: 7, label: "7 días" },
  { age: 30, label: "30 días" },
];

const unique = (values: string[]) => [...new Set(values)];

export function Audit() {
  const { events, eventsCount, eventsPeriod, status } = useBackoffice();
  const [period, setPeriod] = useState(7);
  // El periodo va al servidor: cada uno es un recurso (audit:<días>) y «Cargar más» pide la página siguiente.
  const key = `audit:${period}`;
  const pending = !status[key]?.loaded || status[key].stale;
  useEffect(() => {
    if (pending) void backofficeConsumer.ensure(key);
  }, [key, pending]);
  const error = status[key]?.error;
  const [loadingMore, setLoadingMore] = useState(false);
  const [params] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [who, setWho] = useState("");
  const [org, setOrg] = useState("");
  const [type, setType] = useState("");
  const [notice, setNotice] = useState("");

  const filtering = Boolean(query.trim() || who || org || type);
  // Sin los datos de este periodo no se pinta ni lista, ni vacío, ni recuento (serían los de otro periodo).
  const ready = eventsPeriod === period && Boolean(status[key]?.loaded);
  const inPeriod = ready ? events.filter((e) => e.age < period) : [];
  const shown = filterAuditEvents(inPeriod, { who, org, type, query });
  const days = unique(shown.map((e) => e.day)).map((day) => ({
    day,
    items: shown.filter((e) => e.day === day),
  }));

  const count = (n: number) => `${n} ${n === 1 ? "acción" : "acciones"}`;
  const partial = ready && events.length < eventsCount;
  const footer = !ready
    ? ""
    : filtering
    ? `${count(shown.length)} que ${shown.length === 1 ? "coincide" : "coinciden"} con los filtros${partial ? `, entre las ${events.length} cargadas de ${eventsCount}` : ""}.`
    : partial
      ? `Las ${inPeriod.length} más recientes de ${eventsCount} ${period === 1 ? "de hoy" : `en los últimos ${period} días`}.`
      : period === 1
        ? `${count(inPeriod.length)} hoy.`
        : `${count(inPeriod.length)} en los últimos ${period} días.`;
  // El pie se ve al instante; el lector lo oye cuando se deja de teclear.
  const announced = useDebouncedAnnouncement(footer);

  return (
    <main
      id="main"
      tabIndex={-1}
      className="bo-main page-audit"
      style={{ maxWidth: 1080, padding: "24px 24px 40px" }}
    >
      <div className="es-page-head">
        <div>
          <h1 className="es-page-title">Auditoría</h1>
          <p className="es-page-sub" style={{ display: "block" }}>
            <EsIcon
              name="lock"
              size="sm"
              style={{ marginRight: 4, verticalAlign: -3 }}
            />
            <span>
              Todo lo que hace el equipo de Estiba en las cuentas de los
              clientes. No se puede editar ni borrar.
            </span>
          </p>
        </div>
        <div className="es-toolbar">
          <ExportAction
            filename="auditoria.csv"
            title="Auditoría"
            filters={[
              periods.find((p) => p.age === period)?.label ?? "",
              query.trim() && `Búsqueda: ${query.trim()}`,
              who && `Quién: ${who}`,
              org && `Organización: ${org}`,
              type && `Tipo de acción: ${type}`,
            ]}
            rows={() => [
              [
                "Fecha",
                "Hora",
                "Persona",
                "Acción",
                "Organización",
                "Tipo",
                "Modo",
                "Detalle",
                "Ticket",
                "Motivo",
              ],
              ...shown.map((e) => [
                e.day,
                e.time,
                e.name,
                e.action,
                e.org,
                e.type,
                e.mode,
                e.extra,
                e.ticket,
                e.reason,
              ]),
            ]}
          />
        </div>
      </div>

      <div className="es-toolbar">
        <EsSegmented
          name="audit-period"
          label="Periodo"
          options={periods.map((p) => ({ value: p.age, label: p.label }))}
          value={period}
          onChange={setPeriod}
        />
        <div
          className="es-input-group"
          style={{ width: 300, maxWidth: "100%" }}
        >
          <EsIcon name="search" />
          <input
            className="es-input"
            placeholder="Ticket, organización o persona"
            aria-label="Buscar en la auditoría por ticket, organización o persona"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>
        <FilterChip
          label="Quién"
          value={who}
          options={unique(events.map((e) => e.name))}
          onChange={setWho}
        />
        <FilterChip
          label="Organización"
          value={org}
          options={unique(events.map((e) => e.org))}
          onChange={setOrg}
        />
        <FilterChip
          label="Tipo de acción"
          value={type}
          options={unique(events.map((e) => e.type))}
          onChange={setType}
        />
      </div>

      <div className="es-table-wrap">
        {days.map((d) => (
          <div key={d.day}>
            <h2 className="au-day">{d.day}</h2>
            <ul className="au-list">
              {d.items.map((e, n) => (
                <li className="au" key={`${e.day}-${e.time}-${n}`}>
                  <time className="au__time">{e.time}</time>
                  <span className="es-avatar es-avatar--sm" aria-hidden="true">
                    {initials(e.name)}
                  </span>
                  <div className="au__body">
                    <span style={{ fontSize: 14, lineHeight: "20px" }}>
                      <strong>{e.name}</strong> {e.action}
                    </span>
                    <div className="au__meta">
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 4,
                        }}
                      >
                        <EsIcon name="organization" size="sm" />
                        <Link
                          to={`/organizations/${e.orgId}`}
                          style={{ color: "var(--ink-secondary)" }}
                        >
                          {e.org}
                        </Link>
                      </span>
                      {e.mode && (
                        <span
                          className={
                            e.mode === "Con cambios"
                              ? "es-pill es-pill--warning"
                              : "es-pill"
                          }
                        >
                          {e.mode}
                        </span>
                      )}
                      {e.extra && <span>{e.extra}</span>}
                    </div>
                    {e.reason && (
                      <div className="au__why">
                        {e.ticket && (
                          <span className="es-code" style={{ fontSize: 12 }}>
                            {e.ticket}
                          </span>
                        )}
                        <span>{e.reason}</span>
                      </div>
                    )}
                  </div>
                </li>
              ))}
            </ul>
          </div>
        ))}
        {!ready && !error && (
          <p className="es-empty__text" role="status">
            Cargando acciones…
          </p>
        )}
        {ready && !shown.length && (
          <div className="es-empty">
            <span className="es-empty__icon">
              <EsIcon name="audit" />
            </span>
            <span className="es-empty__title">Sin acciones que mostrar</span>
            <span className="es-empty__text">
              Ninguna acción coincide con los filtros de este periodo.
            </span>
          </div>
        )}
      </div>

      {error && (
        <div className="es-alert es-alert--danger" role="alert">
          <EsIcon name="alert" />
          <div className="es-alert__body">
            <span className="es-alert__title">No se ha podido cargar la auditoría</span>
            <span className="es-alert__text">{error.detail}</span>
            <div className="es-alert__actions">
              <button
                className="es-btn es-btn--sm"
                type="button"
                onClick={() => void backofficeConsumer.retry(key)}
              >
                Reintentar
              </button>
            </div>
          </div>
        </div>
      )}

      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 12,
          color: "var(--ink-tertiary)",
          fontSize: 13,
        }}
      >
        <span aria-hidden="true">{footer}</span>
        <span className="es-sr-only" role="status" aria-atomic="true">
          {announced}
        </span>
        {partial && (
          <button
            className="es-btn es-btn--sm"
            type="button"
            disabled={loadingMore}
            onClick={() => {
              setLoadingMore(true);
              backofficeConsumer
                .loadMoreEvents()
                .catch((e) => setNotice(e instanceof Error ? e.message : "No se han podido cargar más acciones."))
                .finally(() => setLoadingMore(false));
            }}
          >
            Cargar más
          </button>
        )}
      </div>

      <EsNotice notice={notice} onClose={() => setNotice("")} />
    </main>
  );
}
