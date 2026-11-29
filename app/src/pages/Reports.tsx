import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Badge,
  Button,
  Empty,
  ExportButton,
  Kpi,
  PageHeader,
  Panel,
  WarehouseBadge,
} from "../ui";
import {
  useWarehouse,
  warehouseConsumer,
  stockStatus,
  runConsumerAction,
} from "../consumers/warehouse";
import { useSession } from "../consumers/sessions";
import { StatusTabs } from "../components";

export function Reports() {
  const {
    items,
    warehouses,
    shipments,
    cycleCounts,
    scheduledExports,
    analytics,
    analyticsLoading,
    analyticsError,
    shrinkageReasons,
    defaultReportMetrics,
    reportPeriods, reportPolicy, operationalPolicy,
  } = useWarehouse();
  const [params, setParams] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";

  const [period, setPeriod] = useState(reportPolicy.defaultPeriodDays);
  const requestedTab = params.get("tab");
  const [localTab, setLocalTab] = useState<"operations" | "abc" | "shrinkage">(
    "operations",
  );
  const tab: "operations" | "abc" | "shrinkage" =
    requestedTab === "abc" ||
    requestedTab === "shrinkage" ||
    requestedTab === "operations"
      ? requestedTab
      : localTab;
  const setTab = (next: "operations" | "abc" | "shrinkage") => {
    setLocalTab(next);
    if (params.has("tab")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("tab");
      setParams(nextParams, { replace: true });
    }
  };

  const [exportMessage, setExportMessage] = useState("");

  const scopeId = warehouses.find((w) => w.code === scope)?.id;
  // Sin organización activa la petición iría sin X-Organization: se pide al cargar la sesión o al cambiar de organización.
  const { activeOrgId } = useSession();
  useEffect(() => {
    if (activeOrgId) void warehouseConsumer.loadAnalytics(period, scopeId);
  }, [period, scopeId, activeOrgId]);

  const warehouseRows = useMemo(
    () =>
      warehouses.filter(
        (w) => w.active !== false && (scope === "all" || w.code === scope),
      ),
    [warehouses, scope],
  );

  const itemsByWh = useMemo(() => {
    const map = new Map<string, typeof items>();
    for (const item of items) {
      const list = map.get(item.warehouse);
      if (list) list.push(item);
      else map.set(item.warehouse, [item]);
    }
    return map;
  }, [items]);

  const ordersByWh = useMemo(() => {
    const map = new Map<string, typeof shipments>();
    for (const order of shipments) {
      const list = map.get(order.warehouse);
      if (list) list.push(order);
      else map.set(order.warehouse, [order]);
    }
    return map;
  }, [shipments]);

  const scopedShipments = useMemo(
    () => shipments.filter((s) => scope === "all" || s.warehouse === scope),
    [shipments, scope],
  );
  const onTimeShipments = scopedShipments.filter(
    (s) => s.status !== "Con retraso",
  ).length;
  const onTimePct = scopedShipments.length
    ? Math.round((onTimeShipments / scopedShipments.length) * 100)
    : null;

  const scopedCounts = useMemo(
    () => cycleCounts.filter((c) => scope === "all" || c.warehouse === scope),
    [cycleCounts, scope],
  );
  // Misma unidad en numerador y denominador: ubicaciones, solo de recuentos ya contados.
  const closedCounts = scopedCounts.filter(
    (c) => c.status === "Pendiente de aprobar" || c.status === "Aprobado",
  );
  const totalCounted = closedCounts.reduce(
    (n, c) => n + c.locationsCounted,
    0,
  );
  const discrepantCount = closedCounts.reduce(
    (n, c) =>
      n +
      new Set(c.discrepancies.filter((d) => d.diff !== 0).map((d) => d.location))
        .size,
    0,
  );
  const accuracyPct = totalCounted
    ? (
        Math.round(((totalCounted - discrepantCount) / totalCounted) * 1000) / 10
      )
        .toFixed(1)
        .replace(".", ",") + " %"
    : "—";

  const shrinkage = useMemo(
    () =>
      (analytics?.shrinkage ?? []).map((s) => ({
        ...s,
        label: shrinkageReasons[s.reason] ?? s.reason,
      })),
    [analytics, shrinkageReasons],
  );
  const shrinkageUnits = shrinkage.reduce((n, s) => n + s.units, 0);
  const shrinkageValue = shrinkage.reduce((n, s) => n + s.value, 0);
  const pct = (n: number | null) => (n === null ? "—" : `${n.toLocaleString("es-ES")} %`);

  const eur = (n: number) =>
    n.toLocaleString("es-ES", { style: "currency", currency: "EUR" });

  const exportConfig = useMemo(() => {
    if (tab === "abc") {
      return {
        filename: "informe-abc.csv",
        title: "Ocupación y rotación ABC",
        rows: () => [
          [
            "Clasificación",
            "Catálogo",
            "Peso en picking",
            "Ubicaciones",
            "Exactitud",
          ],
          ...(analytics?.abc ?? []).map((r) => [
            r.cls,
            String(r.products),
            pct(r.exitLinesPct),
            String(r.locations),
            pct(r.accuracyPct),
          ]),
        ],
      };
    }
    if (tab === "shrinkage") {
      return {
        filename: "informe-mermas.csv",
        title: "Mermas y diferencias de inventario",
        rows: () => [
          [
            "Motivo",
            "Almacén",
            "Incidencias",
            "Unidades netas",
            "Impacto económico",
          ],
          ...shrinkage.map((s) => [
            s.label,
            s.warehouse,
            String(s.incidents),
            String(-s.units),
            eur(s.value),
          ]),
        ],
      };
    }
    return {
      filename: "informe-operativo.csv",
      title: "Rendimiento operativo por almacén",
      rows: () => [
        [
          "Almacén",
          "Ciudad",
          "Ocupación (%)",
          "Expedidas",
          "Con retraso",
          "Bajo mínimo",
          "Sin stock",
        ],
        ...warehouseRows.map((w) => {
          const wStock = itemsByWh.get(w.code) || [];
          const wOrders = ordersByWh.get(w.code) || [];
          return [
            w.code,
            w.city,
            String(w.occ),
            String(wOrders.filter((s) => s.status === "Expedido").length),
            String(wOrders.filter((s) => s.status === "Con retraso").length),
            String(wStock.filter((i) => stockStatus(i) === "low").length),
            String(wStock.filter((i) => stockStatus(i) === "out").length),
          ];
        }),
      ],
    };
  }, [tab, analytics, shrinkage, warehouseRows, itemsByWh, ordersByWh]);

  return (
    <>
      <PageHeader
        title="Informes"
        subtitle={
          scope === "all"
            ? "Indicadores de nivel de servicio, rotación de inventario y mermas consolidadas"
            : `Rendimiento operativo y análisis de stock de ${scope}`
        }
      >
        <div className="flex gap-2" role="group" aria-label="Periodo">
          {reportPeriods.map(({ days, label }) => (
            <Button
              key={days}
              variant={period === days ? "primary" : "default"}
              aria-pressed={period === days}
              onClick={() => setPeriod(days)}
            >
              {label}
            </Button>
          ))}
        </div>
        <ExportButton
          filename={exportConfig.filename}
          title={exportConfig.title}
          filters={`Almacén: ${scope === "all" ? "Todos" : scope}${tab === "shrinkage" ? ` · Periodo: ${period} días` : ""}`}
          rows={exportConfig.rows}
        >
          Exportar CSV
        </ExportButton>
      </PageHeader>

      {analyticsLoading && <p role="status" className="muted text-sm">Cargando informes…</p>}
      {analyticsError && (
        <div role="alert" className="alert flex items-center justify-between gap-3">
          <span>No se pudieron cargar los informes: {analyticsError}</span>
          <Button onClick={() => void warehouseConsumer.loadAnalytics(period, scopeId)}>Reintentar</Button>
        </div>
      )}

      <div className="kpi-grid">
        <Kpi
          label="Cumplimiento hora de corte"
          value={onTimePct === null ? "—" : `${onTimePct} %`}
          note={defaultReportMetrics.serviceLevelNote}
          warning={
            onTimePct !== null &&
            onTimePct < defaultReportMetrics.serviceLevelTargetPct
          }
        />
        <Kpi
          label="Cobertura de stock (días)"
          value={analytics?.rotationDays == null ? "—" : analytics.rotationDays.toLocaleString("es-ES")}
          note="Existencias actuales entre la salida media diaria"
        />
        <Kpi
          label="Exactitud de inventario"
          value={accuracyPct}
          note={
            totalCounted
              ? `Basado en ${totalCounted} ubicaciones auditadas`
              : "Sin recuentos contados"
          }
        />
        <Kpi
          label="Mermas y roturas"
          value={
            shrinkageUnits > 0 ? eur(shrinkageValue) : "—"
          }
          note={
            shrinkageUnits > 0
              ? `${shrinkageUnits} unidades en ajustes negativos del periodo`
              : "Sin ajustes negativos en el periodo"
          }
        />
      </div>
      <p className="muted text-sm">Datos con hasta 2 min de retraso</p>

      <section className="panel">
        <StatusTabs
          active={tab}
          onChange={setTab}
          tabs={[
            { key: "operations", label: "Rendimiento por almacén" },
            { key: "abc", label: "Ocupación y rotación ABC" },
            { key: "shrinkage", label: "Mermas y diferencias" },
          ]}
        />

        {tab === "operations" && (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Almacén</th>
                    <th>Ocupación media</th>
                    <th>Expediciones a tiempo</th>
                    <th>Retraso medio de recepción</th>
                    <th>Pedidos expedidos/día</th>
                    <th>Roturas de stock</th>
                  </tr>
                </thead>
                <tbody>
                  {warehouseRows.map((w) => {
                    const wStock = itemsByWh.get(w.code) || [];
                    const wOrders = ordersByWh.get(w.code) || [];
                    const wOnTime = wOrders.filter(
                      (s) => s.status !== "Con retraso",
                    ).length;
                    const wPct = wOrders.length
                      ? Math.round((wOnTime / wOrders.length) * 100)
                      : null;
                    const outStock = wStock.filter(
                      (i) => stockStatus(i) === "out",
                    ).length;
                    const stats = analytics?.warehouses[w.id];

                    return (
                      <tr key={w.code}>
                        <td>
                          <WarehouseBadge code={w.code} colorIndex={warehouses.find((warehouse) => warehouse.code === w.code)?.n} />{" "}
                          <strong>{w.name}</strong>
                          <small>
                            {w.city} · {w.locs}
                          </small>
                        </td>
                        <td>
                          <span
                            className={
                              w.occ >= operationalPolicy.occupancyCriticalPct
                                ? "danger"
                                : w.occ >= operationalPolicy.occupancyWarningPct
                                  ? "warning"
                                  : ""
                            }
                          >
                            {w.occ} %
                          </span>
                          <div className="capacity">
                            <span
                              style={{
                                width: `${w.occ}%`,
                                background:
                                  w.occ >= operationalPolicy.occupancyCriticalPct
                                    ? "var(--danger)"
                                    : w.occ >= operationalPolicy.occupancyWarningPct
                                      ? "var(--warning-solid)"
                                      : undefined,
                              }}
                            />
                          </div>
                        </td>
                        <td>
                          <strong>{wPct === null ? "—" : `${wPct} %`}</strong>
                          <small>
                            {wOnTime} de {wOrders.length} órdenes
                          </small>
                        </td>
                        <td>
                          <span>{stats?.receptionDelayMinutes == null ? "—" : `${stats.receptionDelayMinutes.toLocaleString("es-ES")} min`}</span>
                          <small>sobre la hora prevista</small>
                        </td>
                        <td>
                          <strong>{stats ? stats.shippedPerDay.toLocaleString("es-ES") : "—"}</strong>
                          <small>{stats ? `${stats.shipped} en el periodo` : ""}</small>
                        </td>
                        <td>
                          {outStock > 0 ? (
                            <Badge tone="danger">{outStock}</Badge>
                          ) : (
                            <span className="muted">0</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <div className="table-footer">
              <span>
                Indicadores actualizados según los movimientos y expediciones
                registradas
              </span>
            </div>
          </>
        )}

        {tab === "abc" && (
          <>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Clasificación ABC</th>
                    <th>Catálogo</th>
                    <th>Peso en el picking</th>
                    <th>Ubicaciones</th>
                    <th>Exactitud ERI</th>
                  </tr>
                </thead>
                <tbody>
                  {(analytics?.abc ?? []).map((row) => (
                    <tr key={row.cls}>
                      <td>
                        <strong>{row.cls}</strong>
                      </td>
                      <td>{row.products}</td>
                      <td>{pct(row.exitLinesPct)}</td>
                      <td>{row.locations}</td>
                      <td>
                        <Badge tone="success">{pct(row.accuracyPct)}</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </>
        )}

        {tab === "shrinkage" && (
          <>
            {shrinkage.length === 0 ? (
              <Empty
                title="Sin mermas registradas"
                detail="No hay ajustes negativos en el periodo y almacén seleccionados."
              />
            ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Motivo del ajuste</th>
                    <th>Almacén principal</th>
                    <th>Incidencias</th>
                    <th>Unidades netas</th>
                    <th>Impacto económico</th>
                  </tr>
                </thead>
                <tbody>
                  {shrinkage.map((s) => (
                    <tr key={`${s.reason}:${s.warehouse}`}>
                      <td>
                        <strong>{s.label}</strong>
                      </td>
                      <td>
                        <WarehouseBadge code={s.warehouse} colorIndex={warehouses.find((warehouse) => warehouse.code === s.warehouse)?.n} />
                      </td>
                      <td>{s.incidents}</td>
                      <td className="danger font-mono font-bold">
                        -{s.units} uds
                      </td>
                      <td>
                        <strong>{eur(s.value)}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            )}
            <div className="table-footer">
              <span>
                Los ajustes negativos quedan registrados en Movimientos
              </span>
            </div>
          </>
        )}
      </section>

      <div className="split-layout mt-6">
        <Panel title="Exportaciones programadas">
          <div className="p-5 space-y-3 text-sm">
            {scheduledExports.map((exp, idx) => (
              <div
                key={exp.id}
                className={`flex justify-between items-center py-2 ${idx < scheduledExports.length - 1 ? "border-b border-line" : ""}`}
              >
                <div>
                  <strong>{exp.title}</strong>
                  <small className="block muted">
                    {exp.schedule} · {exp.format}
                  </small>
                </div>
                <button
                  type="button"
                  aria-pressed={exp.active}
                  aria-label={`Exportación ${exp.title}`}
                  onClick={() =>
                    void runConsumerAction(
                      () => warehouseConsumer.toggleScheduledExport(exp.id),
                      setExportMessage,
                      "",
                    )
                  }
                >
                  <Badge tone={exp.active ? "success" : "neutral"}>
                    {exp.active ? "Activo" : "En pausa"}
                  </Badge>
                </button>
              </div>
            ))}
            {exportMessage && (
              <p role="status" className="muted text-sm">
                {exportMessage}
              </p>
            )}
          </div>
        </Panel>
      </div>
    </>
  );
}
