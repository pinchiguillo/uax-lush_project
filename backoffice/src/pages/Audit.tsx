import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { Link } from "react-router-dom";
import { EsIcon } from "../components/icons";
import { EsNotice, FilterChip, ExportAction } from "../components/es";
import { initials } from "../components/helpers";
import { useBackoffice } from "../consumers/backoffice";
import { filterAuditEvents } from "../consumers/filters";
import "./Audit.css";

const periods = [
  { age: 1, label: "Hoy" },
  { age: 7, label: "7 días" },
  { age: 30, label: "30 días" },
];

const unique = (values: string[]) => [...new Set(values)];

export function Audit() {
  const { events, auditTotal30Days } = useBackoffice();
  const [period, setPeriod] = useState(7);
  const [params] = useSearchParams();
  const [query, setQuery] = useState(params.get("q") ?? "");
  const [who, setWho] = useState("");
  const [org, setOrg] = useState("");
  const [type, setType] = useState("");
  const [notice, setNotice] = useState("");

  const filtering = Boolean(query.trim() || who || org || type);
  const inPeriod = events.filter((e) => e.age < period);
  const shown = filterAuditEvents(inPeriod, { who, org, type, query });
  const days = unique(shown.map((e) => e.day)).map((day) => ({
    day,
    items: shown.filter((e) => e.day === day),
  }));

  const count = (n: number) => `${n} ${n === 1 ? "acción" : "acciones"}`;
  const footer = filtering
    ? `${count(shown.length)} que ${shown.length === 1 ? "coincide" : "coinciden"} con los filtros.`
    : period === 1
      ? `${count(inPeriod.length)} hoy.`
      : period === 7
        ? `${count(inPeriod.length)} en los últimos ${period} días.`
        : `Las ${inPeriod.length} más recientes de ${auditTotal30Days} en los últimos ${period} días.`;

  return (
    <main
      id="main"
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
        <div className="es-seg" role="group" aria-label="Periodo">
          {periods.map((p) => (
            <button
              key={p.age}
              className={`es-seg__btn${period === p.age ? " is-active" : ""}`}
              type="button"
              aria-pressed={period === p.age}
              onClick={() => setPeriod(p.age)}
            >
              {p.label}
            </button>
          ))}
        </div>
        <div
          className="es-input-group"
          style={{ width: 300, maxWidth: "100%" }}
        >
          <EsIcon name="search" />
          <input
            className="es-input"
            placeholder="Ticket, organización o persona"
            aria-label="Buscar en la auditoría"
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
          <section key={d.day} aria-label={d.day}>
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
          </section>
        ))}
        {!shown.length && (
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
        <span>{footer}</span>
        {period === 30 && (
          <button
            className="es-btn es-btn--sm"
            type="button"
            onClick={() =>
              setNotice(
                "Cargar el resto de acciones de los últimos 30 días necesita la conexión con el registro de auditoría del servidor. Todavía no está disponible.",
              )
            }
          >
            Cargar más
          </button>
        )}
      </div>

      <EsNotice notice={notice} onClose={() => setNotice("")} />
    </main>
  );
}
