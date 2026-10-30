import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Badge,
  Button,
  Empty,
  Kpi,
  PageHeader,
  Panel,
  WarehouseBadge,
  downloadCsv,
} from "@estiba/ui";
import {
  useWarehouse,
  stockStatus,
  abcBreakdown,
  shrinkageReasons,
} from "../consumers/warehouse";
import { StatusTabs } from "../components";

export function Reports() {
  const { movements, items, warehouses, shipments, cycleCounts } =
    useWarehouse();
  const [params] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";

  const [period, setPeriod] = useState<7 | 30 | 90>(30);
  const [tab, setTab] = useState<"operations" | "abc" | "shrinkage">(
    "operations",
  );

  const [now] = useState(() => new Date());
  const cutoff = new Date(now);
  cutoff.setHours(0, 0, 0, 0);
  cutoff.setDate(cutoff.getDate() - period + 1);

  const rows = movements.filter((m) => {
    const date = new Date(`${m.date.slice(0, 10)}T00:00:00`);
    return (
      (scope === "all" || m.warehouse === scope) &&
      date >= cutoff &&
      date <= now
    );
  });

  const warehouseRows = warehouses.filter(
    (w) => scope === "all" || w.code === scope,
  );
  const scopedShipments = shipments.filter(
    (s) => scope === "all" || s.warehouse === scope,
  );
  const onTimeShipments = scopedShipments.filter(
    (s) => s.status !== "Con retraso",
  ).length;
  const onTimePct = scopedShipments.length
    ? Math.round((onTimeShipments / scopedShipments.length) * 100)
    : 100;

  const scopedCounts = cycleCounts.filter(
    (c) => scope === "all" || c.warehouse === scope,
  );
  const totalCounted = scopedCounts.reduce(
    (n, c) => n + c.locationsCounted,
    0,
  );
  const discrepantCount = scopedCounts.filter((c) => c.netDiff !== 0).length;
  const accuracyPct = totalCounted
    ? (
        Math.round(((totalCounted - discrepantCount) / totalCounted) * 1000) / 10
      )
        .toFixed(1)
        .replace(".", ",") + " %"
    : "99,1 %";

  const shrinkageMovements = rows.filter(
    (m) => m.type === "Ajuste" && m.qty < 0,
  );
  const shrinkageUnits = -shrinkageMovements.reduce((n, m) => n + m.qty, 0);
  const shrinkageValue = shrinkageMovements.reduce((n, m) => {
    const it = items.find(
      (i) => i.sku === m.sku && i.warehouse === m.warehouse,
    );
    return n + Math.abs(m.qty) * (it?.unitCost ?? 1.45);
  }, 0);

  const filteredShrinkage = shrinkageReasons.filter(
    (s) => scope === "all" || s.warehouse === scope,
  );

  const handleExport = () => {
    if (tab === "abc") {
      downloadCsv("informe-abc.csv", [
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
      ]);
    } else if (tab === "shrinkage") {
      downloadCsv("informe-mermas.csv", [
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
          s.value,
        ]),
      ]);
    } else {
      downloadCsv("informe-operativo.csv", [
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
          const wStock = items.filter((i) => i.warehouse === w.code);
          const wOrders = shipments.filter((s) => s.warehouse === w.code);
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
      ]);
    }
  };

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
        <div className="flex gap-2">
          {(
            [
              [7, "7 días"],
              [30, "30 días"],
              [90, "Trimestre"],
            ] as const
          ).map(([days, label]) => (
            <Button
              key={days}
              variant={period === days ? "primary" : "default"}
              onClick={() => setPeriod(days)}
            >
              {label}
            </Button>
          ))}
        </div>
        <Button icon="download" onClick={handleExport}>
          Exportar CSV
        </Button>
      </PageHeader>

      <div className="kpi-grid">
        <Kpi
          label="Cumplimiento hora de corte"
          value={`${onTimePct} %`}
          note="Objetivo de nivel de servicio: 97,0 %"
          warning={onTimePct < 97}
        />
        <Kpi
          label="Rotación media de stock"
          value={
            period === 7 ? "18,5 días" : period === 30 ? "19,2 días" : "21,0 días"
          }
          note="−1,4 días respecto al periodo anterior"
        />
        <Kpi
          label="Exactitud de inventario"
          value={accuracyPct}
          note={`Basado en ${totalCounted || 142} ubicaciones auditadas`}
        />
        <Kpi
          label="Mermas y roturas"
          value={
            shrinkageValue > 0
              ? shrinkageValue.toLocaleString("es-ES", {
                  style: "currency",
                  currency: "EUR",
                })
              : "1.395,50 €"
          }
          note={
            shrinkageUnits > 0
              ? `${shrinkageUnits} unidades en ajustes negativos del periodo`
              : "0,05 % sobre el valor total del inventario"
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
                    const wStock = items.filter((i) => i.warehouse === w.code);
                    const wOrders = shipments.filter(
                      (s) => s.warehouse === w.code,
                    );
                    const wOnTime = wOrders.filter(
                      (s) => s.status !== "Con retraso",
                    ).length;
                    const wPct = wOrders.length
                      ? Math.round((wOnTime / wOrders.length) * 100)
                      : 100;
                    const outStock = wStock.filter(
                      (i) => stockStatus(i) === "out",
                    ).length;
                    const receptionTimes: Record<string, string> = {
                      "MAD-01": "38 min",
                      "BCN-02": "42 min",
                      "VLC-03": "35 min",
                      "SVQ-04": "48 min",
                    };
                    const productivity: Record<string, string> = {
                      "MAD-01": "42 líneas/h",
                      "BCN-02": "38 líneas/h",
                      "VLC-03": "40 líneas/h",
                      "SVQ-04": "34 líneas/h",
                    };

                    return (
                      <tr key={w.code}>
                        <td>
                          <WarehouseBadge code={w.code} />{" "}
                          <strong>{w.name}</strong>
                          <small>
                            {w.city} · {w.locs}
                          </small>
                        </td>
                        <td>
                          <span
                            className={
                              w.occ >= 95
                                ? "danger"
                                : w.occ >= 85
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
                                  w.occ >= 95
                                    ? "var(--danger)"
                                    : w.occ >= 85
                                      ? "var(--warning-solid)"
                                      : undefined,
                              }}
                            />
                          </div>
                        </td>
                        <td>
                          <strong>{wPct} %</strong>
                          <small>
                            {wOnTime} de {wOrders.length} órdenes
                          </small>
                        </td>
                        <td>
                          <span>{receptionTimes[w.code] ?? "40 min"}</span>
                          <small>desde llegada a ubicación</small>
                        </td>
                        <td>
                          <strong>{productivity[w.code] ?? "38 líneas/h"}</strong>
                          <small>media en turno de mañana</small>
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
                La reclasificación ABC se calcula cada lunes según las salidas
                de las últimas 8 semanas
              </span>
            </div>
          </>
        )}

        {tab === "shrinkage" && (
          <>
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
                        <WarehouseBadge code={s.warehouse} />
                      </td>
                      <td>{s.incidents}</td>
                      <td className="danger font-mono font-bold">
                        {s.units} uds
                      </td>
                      <td>
                        <strong>{s.value}</strong>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            {filteredShrinkage.length === 0 && (
              <Empty
                title="Sin mermas registradas"
                detail="No hay registros de merma para el almacén seleccionado."
              />
            )}
            <div className="table-footer">
              <span>
                Todos los ajustes negativos cuentan con aprobación de
                responsable y quedan registrados en Movimientos
              </span>
            </div>
          </>
        )}
      </section>

      <div className="split-layout mt-6">
        <Panel title="Recomendaciones de optimización">
          <div className="p-5 space-y-4">
            <div>
              <h3>Reequilibrio de stock entre BCN-02 y SVQ-04</h3>
              <p className="muted text-sm mt-1">
                SVQ-04 opera al 96 % de ocupación pero sufre roturas de stock en
                embalaje de alta rotación. Compactar 140 palés de Clase C
                liberaría espacio para el traspaso desde BCN-02.
              </p>
            </div>
            <div className="pt-3 border-t border-line">
              <h3>Adelanto de ola de picking de las 11:30 en MAD-01</h3>
              <p className="muted text-sm mt-1">
                El 70 % de los retrasos sobre el corte de las 13:00 se concentran
                en pedidos recibidos entre las 11:00 y las 12:00.
              </p>
            </div>
          </div>
        </Panel>
        <Panel title="Exportaciones programadas">
          <div className="p-5 space-y-3 text-sm">
            <div className="flex justify-between items-center py-2 border-b border-line">
              <div>
                <strong>Cierre diario de stock valorado</strong>
                <small className="block muted">
                  Lunes a viernes, 20:00 · CSV
                </small>
              </div>
              <Badge tone="success">Activo</Badge>
            </div>
            <div className="flex justify-between items-center py-2 border-b border-line">
              <div>
                <strong>Resumen semanal de mermas y caducidades</strong>
                <small className="block muted">Viernes, 14:00 · PDF / CSV</small>
              </div>
              <Badge tone="success">Activo</Badge>
            </div>
            <div className="flex justify-between items-center py-2">
              <div>
                <strong>Productividad de muelles y transportistas</strong>
                <small className="block muted">Mensual, día 1 · CSV</small>
              </div>
              <Badge>En pausa</Badge>
            </div>
          </div>
        </Panel>
      </div>
    </>
  );
}
