import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Badge,
  Button,
  Kpi,
  PageHeader,
  Panel,
  WarehouseBadge,
  downloadCsv,
} from "@estiba/ui";
import { abcBreakdown, shrinkageReasons, warehouses } from "../data";
import { StatusTabs } from "../components";

export function Reports() {
  const [params] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";

  const [period, setPeriod] = useState<"7d" | "30d" | "90d">("30d");
  const [tab, setTab] = useState<"operations" | "abc" | "shrinkage">(
    "operations",
  );

  const rows = warehouses.filter((w) => scope === "all" || w.code === scope);
  const filteredShrinkage = shrinkageReasons.filter(
    (s) => scope === "all" || s.warehouse === scope,
  );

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
          {[
            ["7d", "7 días"],
            ["30d", "30 días"],
            ["90d", "Trimestre"],
          ].map(([key, label]) => (
            <Button
              key={key}
              variant={period === key ? "primary" : "default"}
              onClick={() => setPeriod(key as "7d" | "30d" | "90d")}
            >
              {label}
            </Button>
          ))}
        </div>
        <Button
          icon="download"
          onClick={() =>
            downloadCsv("informe-operativo.csv", [
              [
                "Almacén",
                "Ciudad",
                "Ocupación (%)",
                "Expedidas hoy",
                "Con retraso",
                "Bajo mínimo",
                "Sin stock",
              ],
              ...rows.map((w) => [
                w.code,
                w.city,
                String(w.occ),
                String(w.shipped),
                String(w.late),
                String(w.low),
                String(w.out),
              ]),
            ])
          }
        >
          Exportar CSV
        </Button>
      </PageHeader>

      <div className="kpi-grid">
        <Kpi
          label="Cumplimiento hora de corte"
          value={period === "7d" ? "94,4 %" : period === "30d" ? "96,1 %" : "95,8 %"}
          note="Objetivo de nivel de servicio: 97,0 %"
          warning
        />
        <Kpi
          label="Rotación media de stock"
          value={period === "7d" ? "18,5 días" : "19,2 días"}
          note="−1,4 días respecto al periodo anterior"
        />
        <Kpi
          label="Exactitud de inventario"
          value="99,1 %"
          note="Basado en 142 ubicaciones auditadas"
        />
        <Kpi
          label="Mermas y roturas"
          value="1.395,50 €"
          note="0,05 % sobre el valor total del inventario"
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
                  {rows.map((w) => {
                    const totalOrders =
                      w.shipped + w.packed + w.picking + w.pending;
                    const onTimePct = Math.round(
                      ((totalOrders - w.late) / totalOrders) * 100,
                    );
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
                          <strong>{onTimePct} %</strong>
                          <small>{w.late} con retraso hoy</small>
                        </td>
                        <td>
                          <strong>
                            {w.code === "MAD-01"
                              ? "42 min"
                              : w.code === "BCN-02"
                                ? "36 min"
                                : "48 min"}
                          </strong>
                          <small>Desde llegada a ubicación</small>
                        </td>
                        <td>
                          <strong>
                            {w.code === "BCN-02"
                              ? "38 lín./h"
                              : w.code === "MAD-01"
                                ? "35 lín./h"
                                : "31 lín./h"}
                          </strong>
                        </td>
                        <td>
                          {w.out > 0 ? (
                            <Badge tone="danger">{w.out} sin stock</Badge>
                          ) : (
                            <Badge tone="success">0 sin stock</Badge>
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
                Datos consolidados de ejemplo ({period === "7d" ? "últimos 7 días" : period === "30d" ? "últimos 30 días" : "último trimestre"})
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
                La reclasificación ABC se calcula cada lunes según las salidas de
                las últimas 8 semanas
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
            <div className="table-footer">
              <span>
                Todos los ajustes negativos cuentan con aprobación de responsable
                y quedan registrados en Movimientos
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
                SVQ-04 opera al 96 % de ocupación pero sufre 10 roturas de stock
                en embalaje de alta rotación. Compactar 140 palés de Clase C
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
                <small className="block muted">Lunes a viernes, 20:00 · CSV</small>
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
