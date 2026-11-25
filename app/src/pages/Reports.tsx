import { useMemo, useState } from "react";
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
import { StatusTabs } from "../components";

export function Reports() {
  const {
    movements,
    items,
    warehouses,
    shipments,
    cycleCounts,
    scheduledExports,
    abcBreakdown,
    defaultReportMetrics,
    reportRotationByPeriod,
    warehouseBenchmarks,
    reportRecommendations,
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
  const [now] = useState(() => new Date());

  const rows = useMemo(() => {
    const cutoff = new Date(now);
    cutoff.setHours(0, 0, 0, 0);
    cutoff.setDate(cutoff.getDate() - period + 1);
    return movements.filter((m) => {
      const date = new Date(`${m.date.slice(0, 10)}T00:00:00`);
      return (
        (scope === "all" || m.warehouse === scope) &&
        date >= cutoff &&
        date <= now
      );
    });
  }, [movements, scope, period, now]);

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

  const itemByWhAndSku = useMemo(() => {
    const map = new Map<string, (typeof items)[number]>();
    for (const item of items) {
      map.set(`${item.warehouse}:${item.sku}`, item);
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

  const { shrinkageUnits, shrinkageValue } = useMemo(() => {
    let units = 0;
    let value = 0;
    for (const m of rows) {
      if (m.type === "Ajuste" && m.qty < 0) {
        const absQty = Math.abs(m.qty);
        units += absQty;
        const it = itemByWhAndSku.get(`${m.warehouse}:${m.sku}`);
        if (it?.unitCost != null) value += absQty * it.unitCost;
      }
    }
    return { shrinkageUnits: units, shrinkageValue: value };
  }, [rows, itemByWhAndSku]);

  // Misma fuente que el KPI: ajustes negativos del periodo, por motivo y almacén.
  const filteredShrinkage = useMemo(() => {
    const groups = new Map<
      string,
      { reason: string; warehouse: string; incidents: number; units: number; value: number }
    >();
    for (const m of rows) {
      if (m.type !== "Ajuste" || m.qty >= 0) continue;
      const key = `${m.destination}:${m.warehouse}`;
      const g = groups.get(key) ?? {
        reason: m.destination,
        warehouse: m.warehouse,
        incidents: 0,
        units: 0,
        value: 0,
      };
      g.incidents += 1;
      g.units += m.qty;
      g.value += -m.qty * (itemByWhAndSku.get(`${m.warehouse}:${m.sku}`)?.unitCost ?? 0);
      groups.set(key, g);
    }
    return [...groups.values()];
  }, [rows, itemByWhAndSku]);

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
            "Ocupación",
            "Exactitud",
            "Criterio",
          ],
          ...abcBreakdown.map((r) => [
            r.cls,
            r.skus,
            r.movementsShare,
            r.occupancy,
            r.accuracy,
            r.note,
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
          ...filteredShrinkage.map((s) => [
            s.reason,
            s.warehouse,
            String(s.incidents),
            String(s.units),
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
  }, [tab, filteredShrinkage, warehouseRows, itemsByWh, ordersByWh, abcBreakdown]);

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
          label="Rotación media de stock"
          value={reportRotationByPeriod[period]}
          note={defaultReportMetrics.rotationNote}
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
                    <th>Tiempo medio de recepción</th>
                    <th>Líneas / hora por operario</th>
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
                    const benchmark = warehouseBenchmarks[w.code];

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
                          <span>{benchmark?.receptionTime ?? "—"}</span>
                          <small>desde llegada a ubicación</small>
                        </td>
                        <td>
                          <strong>{benchmark?.productivity ?? "—"}</strong>
                          <small>líneas por hora</small>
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
                    <th>Ocupación de zona</th>
                    <th>Exactitud ERI</th>
                    <th>Criterio de ubicación</th>
                  </tr>
                </thead>
                <tbody>
                  {abcBreakdown.map((row) => (
                    <tr key={row.cls}>
                      <td>
                        <strong>{row.cls}</strong>
                      </td>
                      <td>{row.skus}</td>
                      <td>{row.movementsShare}</td>
                      <td>{row.occupancy}</td>
                      <td>
                        <Badge tone="success">{row.accuracy}</Badge>
                      </td>
                      <td className="muted">{row.note}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-footer">
              <span>
                {reportPolicy.abcSchedule}
              </span>
            </div>
          </>
        )}

        {tab === "shrinkage" && (
          <>
            {filteredShrinkage.length === 0 ? (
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
                  {filteredShrinkage.map((s) => (
                    <tr key={s.reason}>
                      <td>
                        <strong>{s.reason}</strong>
                      </td>
                      <td>
                        <WarehouseBadge code={s.warehouse} colorIndex={warehouses.find((warehouse) => warehouse.code === s.warehouse)?.n} />
                      </td>
                      <td>{s.incidents}</td>
                      <td className="danger font-mono font-bold">
                        {s.units} uds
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
        <Panel title="Recomendaciones de optimización">
          <div className="p-5 space-y-4">
            {reportRecommendations.map((rec, idx) => (
              <div
                key={rec.id}
                className={idx > 0 ? "pt-3 border-t border-line" : ""}
              >
                <h3>{rec.title}</h3>
                <p className="muted text-sm mt-1">{rec.detail}</p>
              </div>
            ))}
          </div>
        </Panel>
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
