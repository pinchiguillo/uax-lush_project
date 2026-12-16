import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { EsIcon } from "../components/icons";
import {
  EsTabs,
  EsToast,
  ExportAction,
  FilterChip,
} from "../components/es";
import { AddOrganizationDialog } from "../components/AddOrganizationDialog";
import { initials, useDebouncedAnnouncement } from "../components/helpers";
import { useBackoffice } from "../consumers/backoffice";
import { useCan } from "../consumers/roles";
import { filterOrganizations, isNearLimit } from "../consumers/filters";
import { statusPill } from "../consumers/status";
import type { OrganizationStatus } from "../types";
import "./Organizations.css";

const PAGE_SIZE = 12;

const TABS: { key: "" | OrganizationStatus; label: string; total: "Todas" | OrganizationStatus }[] = [
  { key: "", label: "Todas", total: "Todas" },
  { key: "Activa", label: "Activas", total: "Activa" },
  { key: "En prueba", label: "En prueba", total: "En prueba" },
  { key: "Cobro fallido", label: "Cobro fallido", total: "Cobro fallido" },
  { key: "Suspendida", label: "Suspendidas", total: "Suspendida" },
  { key: "Baja", label: "Bajas", total: "Baja" },
];

export function Organizations() {
  const { organizations, organizationTotals, accountManagers } = useBackoffice();
  const can = useCan();
  const [params, setParams] = useSearchParams();
  const [query, setQuery] = useState("");
  const [plan, setPlan] = useState("");
  const [owner, setOwner] = useState("");
  const [province, setProvince] = useState("");
  const [asc, setAsc] = useState(false);
  const [page, setPage] = useState(0);
  const [adding, setAdding] = useState(false);
  const [toast, setToast] = useState("");

  const rawStatus = params.get("status") ?? "";
  const status = TABS.some((t) => t.key === rawStatus && t.key)
    ? (rawStatus as OrganizationStatus)
    : "";
  const near = params.get("near") === "1";

  const setParam = (key: string, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
    setPage(0);
  };

  const plans = [...new Map(
    [...organizations]
      .sort((a, b) => a.maxWh - b.maxWh)
      .map((o) => [o.plan, o.plan]),
  ).keys()];

  const unique = (pick: (o: (typeof organizations)[number]) => string) =>
    [...new Set(organizations.map(pick).filter(Boolean))].sort((a, b) =>
      a.localeCompare(b, "es"),
    );

  const filtered = filterOrganizations(organizations, {
    status,
    plan,
    owner,
    province,
    near,
    query,
  });
  const sorted = asc ? [...filtered].reverse() : filtered;
  const hasFilters = Boolean(
    status || plan || owner || province || near || query.trim(),
  );
  const total = hasFilters ? sorted.length : organizationTotals.Todas;
  const pages = Math.max(1, Math.ceil(sorted.length / PAGE_SIZE));
  const current = Math.min(page, pages - 1);
  const start = current * PAGE_SIZE;
  const rows = sorted.slice(start, start + PAGE_SIZE);
  const from = rows.length ? start + 1 : 0;
  const to = start + rows.length;

  // Recuento para lectores de pantalla: solo el resultado, con pequeño retardo
  // para no anunciar cada pulsación del buscador.
  const summary =
    total === 0 || rows.length === 0
      ? "Ninguna organización coincide"
      : `${total} organizaciones, mostrando ${from}–${to}, página ${current + 1} de ${pages}, ordenadas por última actividad ${asc ? "de más antigua a más reciente" : "de más reciente a más antigua"}`;
  const announced = useDebouncedAnnouncement(summary);

  const exportRows = () => [
    ["Código", "Nombre", "CIF", "Plan", "Estado", "Almacenes", "Personas", "Alta", "Última actividad", "Gestor de cuenta"],
    ...sorted.map((o) => [
      o.code,
      o.name,
      o.cif,
      o.plan,
      o.status,
      `${o.warehouses} de ${o.maxWh}`,
      `${o.people} de ${o.maxPeople}`,
      o.joined,
      o.last,
      o.owner,
    ]),
  ];

  return (
    <main
      id="main"
      tabIndex={-1}
      className="page-organizations"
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
          <h1 className="es-page-title">Organizaciones</h1>
          <p className="es-page-sub">
            <span>
              {organizationTotals.Todas} organizaciones cliente,{" "}
              {organizationTotals.Activa} activas
            </span>
          </p>
        </div>
        <div className="es-toolbar">
          <ExportAction
            filename="organizaciones.csv"
            title="Organizaciones"
            filters={[
              status,
              plan && `Plan ${plan}`,
              owner && `Gestor ${owner}`,
              province && `Provincia ${province}`,
              near && "Cerca del límite",
              query.trim() && `Búsqueda "${query.trim()}"`,
            ].filter((f): f is string => Boolean(f))}
            rows={exportRows}
          />
          {can("createOrganization") && (
            <button
              className="es-btn es-btn--primary"
              type="button"
              onClick={() => setAdding(true)}
            >
              <EsIcon name="plus" />
              Añadir organización
            </button>
          )}
        </div>
      </div>

      <EsTabs
        label="Filtrar por estado"
        variant="filter"
        announce={false}
        tabs={TABS.map((t) => ({
          key: t.key,
          label: t.label,
          count: organizationTotals[t.total],
        }))}
        active={status}
        onChange={(key) => setParam("status", key)}
      />

      <div className="es-toolbar">
        <div className="es-input-group" style={{ width: 320, maxWidth: "100%" }}>
          <EsIcon name="search" />
          <input
            className="es-input"
            placeholder="Nombre, CIF o código ORG"
            aria-label="Buscar organizaciones por nombre, CIF o código ORG"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setPage(0);
            }}
          />
        </div>
        <FilterChip
          label="Plan"
          value={plan}
          options={plans}
          onChange={(v) => {
            setPlan(v);
            setPage(0);
          }}
        />
        <FilterChip
          label="Gestor de cuenta"
          value={owner}
          options={accountManagers.map((m) => m.name)}
          searchable={{
            placeholder: "Buscar gestor",
            empty: "Ningún gestor coincide",
          }}
          onChange={(v) => {
            setOwner(v);
            setPage(0);
          }}
        />
        <FilterChip
          label="Provincia"
          value={province}
          options={unique((o) => o.province)}
          onChange={(v) => {
            setProvince(v);
            setPage(0);
          }}
        />
        <button
          className={`es-chip ${near ? "is-active" : ""}`.trim()}
          type="button"
          aria-pressed={near}
          onClick={() => setParam("near", near ? "" : "1")}
        >
          <EsIcon name="plus" size="sm" />
          Cerca del límite
        </button>
      </div>

      {rows.length ? (
        <div className="es-table-wrap" style={{ overflowX: "auto" }}>
          <table className="es-table" style={{ minWidth: 1060 }}>
            <caption className="es-sr-only">Listado de organizaciones</caption>
            <thead>
              <tr>
                <th scope="col">Organización</th>
                <th scope="col">Plan</th>
                <th scope="col">Estado</th>
                <th scope="col">Almacenes</th>
                <th scope="col">Personas</th>
                <th scope="col">Alta</th>
                <th scope="col" aria-sort={asc ? "ascending" : "descending"}>
                  <button
                    className="es-th-sort"
                    type="button"
                    onClick={() => {
                      setAsc(!asc);
                      setPage(0);
                    }}
                  >
                    Última actividad
                    <EsIcon name={asc ? "arrow-up" : "arrow-down"} />
                  </button>
                </th>
                <th scope="col">Gestor de cuenta</th>
                <th scope="col" className="es-table__actions">
                  <span className="es-sr-only">Indicador de ficha</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => {
                const whWarn = isNearLimit(o.warehouses, o.maxWh);
                const pplWarn = isNearLimit(o.people, o.maxPeople);
                const to = `/organizations/${o.id}`;
                return (
                  <tr key={o.id}>
                    <td style={{ height: 56 }}>
                      <div className="es-cell-title" style={{ maxWidth: 260 }}>
                        <Link
                          className="es-row-link es-cell-title__main"
                          to={to}
                          style={{ display: "block", textDecoration: "none" }}
                        >
                          {o.name}
                        </Link>
                        <span className="es-cell-title__sub">
                          <span
                            className="es-code es-code--plain"
                            style={{ fontSize: 12 }}
                          >
                            {o.code}
                          </span>
                          <span>CIF {o.cif}</span>
                        </span>
                      </div>
                    </td>
                    <td>
                      <div className="es-cell-title">
                        <span style={{ fontSize: 13, fontWeight: 600 }}>
                          {o.plan}
                        </span>
                        {o.planNote && (
                          <span className="es-cell-title__sub">{o.planNote}</span>
                        )}
                      </div>
                    </td>
                    <td>
                      <span className={statusPill(o.status)}>{o.status}</span>
                    </td>
                    <td>
                      <span
                        className={`bo-use${whWarn ? " bo-use--warn" : ""}`}
                      >
                        {whWarn && <EsIcon name="warning" size="sm" />}
                        {whWarn && <span className="es-sr-only">Cerca del límite del plan: </span>}
                        {o.warehouses} de {o.maxWh}
                      </span>
                    </td>
                    <td>
                      <span
                        className={`bo-use${pplWarn ? " bo-use--warn" : ""}`}
                      >
                        {pplWarn && <EsIcon name="warning" size="sm" />}
                        {pplWarn && <span className="es-sr-only">Cerca del límite del plan: </span>}
                        {o.people} de {o.maxPeople}
                      </span>
                    </td>
                    <td>
                      <span
                        className="body-sm"
                        style={{ whiteSpace: "nowrap", color: "var(--ink-secondary)" }}
                      >
                        {o.joined}
                      </span>
                    </td>
                    <td>
                      <span
                        className="body-sm"
                        style={{ whiteSpace: "nowrap", color: "var(--ink-secondary)" }}
                      >
                        {o.last}
                      </span>
                    </td>
                    <td>
                      <span
                        style={{
                          display: "inline-flex",
                          alignItems: "center",
                          gap: 8,
                          whiteSpace: "nowrap",
                          fontSize: 13,
                        }}
                      >
                        <span className="es-avatar es-avatar--sm" aria-hidden="true">
                          {initials(o.owner)}
                        </span>
                        {o.owner}
                      </span>
                    </td>
                    <td className="es-table__actions">
                      <span aria-hidden="true">
                        <EsIcon name="chevron-right" />
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="es-empty">
          <p className="es-empty__title">Ninguna organización coincide</p>
          <p className="es-empty__text">
            Prueba con otro nombre, CIF o código, o quita algún filtro.
          </p>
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
        <span>
          Ordenadas por última actividad
          {asc ? " (de más antigua a más reciente)" : ""}. Mostrando {from}–
          {to} de {total}.
        </span>
        <p role="status" aria-atomic="true" className="es-sr-only">
          {announced}
        </p>
        {/* aria-disabled en vez de disabled: el botón pulsado que llega al
            límite conserva el foco. */}
        <nav
          aria-label="Paginación de organizaciones"
          style={{ display: "flex", gap: 8 }}
        >
          <button
            className="es-btn es-btn--sm"
            type="button"
            aria-disabled={current === 0}
            onClick={() => current > 0 && setPage(current - 1)}
          >
            Anterior
          </button>
          <button
            className="es-btn es-btn--sm"
            type="button"
            aria-disabled={current >= pages - 1}
            onClick={() => current < pages - 1 && setPage(current + 1)}
          >
            Siguiente
          </button>
        </nav>
      </div>

      {adding && (
        <AddOrganizationDialog
          onClose={() => setAdding(false)}
          onCreated={(created) => {
            setAdding(false);
            setQuery("");
            setPlan("");
            setOwner("");
            setProvince("");
            setAsc(false);
            setPage(0);
            setParams(new URLSearchParams(), { replace: true });
            setToast(`Se ha añadido ${created.name}.`);
          }}
        />
      )}
      <EsToast message={toast} icon="check" onClose={() => setToast("")} />
    </main>
  );
}
