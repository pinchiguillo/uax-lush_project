import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Avatar,
  Badge,
  Button,
  Empty,
  Kpi,
  PageHeader,
  SearchInput,
  WarehouseBadge,
  downloadCsv,
} from "@estiba/ui";
import { cycleCounts, warehouses } from "../data";
import { ActionModal, StatusTabs } from "../components";
import type { BadgeTone, CountStatus } from "../types";

const countTone: Record<CountStatus, BadgeTone> = {
  "Pendiente de aprobar": "warning",
  "En curso": "primary",
  Programado: "neutral",
  Aprobado: "success",
};

export function Counts() {
  const [params] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";

  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"all" | CountStatus>("all");
  const [selectedCode, setSelectedCode] = useState(cycleCounts[0].code);
  const [notice, setNotice] = useState("");

  const scopedCounts = cycleCounts.filter(
    (c) => scope === "all" || c.warehouse === scope,
  );
  const rows = scopedCounts.filter(
    (c) =>
      (tab === "all" || c.status === tab) &&
      `${c.code} ${c.zone} ${c.scope} ${c.operator}`
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  const selected =
    rows.find((c) => c.code === selectedCode) || rows[0] || cycleCounts[0];

  return (
    <>
      <PageHeader
        title="Recuentos"
        subtitle={
          scope === "all"
            ? "Recuentos cíclicos y auditorías de ubicación · 1 pendiente de aprobación en MAD-01"
            : `Auditorías e inventario físico en ${scope}`
        }
      >
        <Button
          icon="download"
          onClick={() =>
            downloadCsv("recuentos.csv", [
              [
                "Código",
                "Almacén",
                "Zona",
                "Operario",
                "Ubicaciones contadas",
                "Diferencia neta",
                "Estado",
              ],
              ...rows.map((c) => [
                c.code,
                c.warehouse,
                c.zone,
                c.operator,
                `${c.locationsCounted}/${c.locationsTotal}`,
                String(c.netDiff),
                c.status,
              ]),
            ])
          }
        >
          Exportar
        </Button>
        <Button
          icon="plus"
          variant="primary"
          onClick={() =>
            setNotice(
              "La planificación de nuevos recuentos cíclicos por pasillo o rotación ABC requiere conexión con la API de inventario.",
            )
          }
        >
          Nuevo recuento
        </Button>
      </PageHeader>

      <div className="kpi-grid">
        <Kpi
          label="Recuentos activos"
          value="2"
          note="CT-0109 en MAD-01 y CT-0110 en BCN-02"
        />
        <Kpi
          label="Pendientes de aprobar"
          value="1"
          note="Pasillo 07 en MAD-01 (−12 uds netas)"
          warning
        />
        <Kpi
          label="Ubicaciones verificadas"
          value="92 / 130"
          note="En el plan semanal de los 4 almacenes"
        />
        <Kpi
          label="Exactitud de stock (ERI)"
          value="99,1 %"
          note="+0,3 ptos respecto al mes anterior"
        />
      </div>

      <div className="detail-layout">
        <section className="panel">
          <StatusTabs
            active={tab}
            onChange={setTab}
            tabs={[
              { key: "all", label: "Todos", count: scopedCounts.length },
              {
                key: "Pendiente de aprobar",
                label: "Pendientes de aprobar",
                count: scopedCounts.filter(
                  (c) => c.status === "Pendiente de aprobar",
                ).length,
              },
              {
                key: "En curso",
                label: "En curso",
                count: scopedCounts.filter((c) => c.status === "En curso")
                  .length,
              },
              {
                key: "Programado",
                label: "Programados",
                count: scopedCounts.filter((c) => c.status === "Programado")
                  .length,
              },
              {
                key: "Aprobado",
                label: "Aprobados",
                count: scopedCounts.filter((c) => c.status === "Aprobado")
                  .length,
              },
            ]}
          />
          <div className="toolbar">
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Buscar por código, pasillo, zona u operario"
            />
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Recuento</th>
                  <th>Almacén / Zona</th>
                  <th>Progreso</th>
                  <th>Diferencia</th>
                  <th>Contado por</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((c) => (
                  <tr
                    key={c.code}
                    className={selected?.code === c.code ? "selected-row" : ""}
                  >
                    <td>
                      <button
                        type="button"
                        className="text-left"
                        onClick={() => setSelectedCode(c.code)}
                      >
                        <strong className="font-mono">{c.code}</strong>
                        <small>{c.startedAt}</small>
                      </button>
                    </td>
                    <td>
                      <WarehouseBadge code={c.warehouse} />{" "}
                      <strong>{c.zone}</strong>
                      <small>{c.scope}</small>
                    </td>
                    <td>
                      {c.locationsCounted} / {c.locationsTotal} ubic.
                      <div className="capacity">
                        <span
                          style={{
                            width: `${(100 * c.locationsCounted) / c.locationsTotal}%`,
                          }}
                        />
                      </div>
                    </td>
                    <td>
                      <strong
                        className={
                          c.netDiff < 0
                            ? "danger"
                            : c.netDiff > 0
                              ? "warning"
                              : "muted"
                        }
                      >
                        {c.netDiff === 0
                          ? "Sin diferencias"
                          : `${c.netDiff > 0 ? `+${c.netDiff}` : c.netDiff} uds`}
                      </strong>
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <Avatar name={c.operator} />
                        <span>{c.operator}</span>
                      </div>
                    </td>
                    <td>
                      <Badge tone={countTone[c.status]}>{c.status}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && <Empty />}
          <div className="table-footer">
            <span>
              Los operarios proponen el conteo; la aprobación aplica el ajuste de
              stock con firma de responsable
            </span>
          </div>
        </section>

        {selected && (
          <aside className="panel detail-pane" aria-label="Detalle de recuento">
            <div className="panel-heading">
              <div>
                <h2>{selected.code}</h2>
                <small className="font-mono subtle">
                  {selected.warehouse} · {selected.zone}
                </small>
              </div>
              <Badge tone={countTone[selected.status]}>{selected.status}</Badge>
            </div>
            <div className="detail-body">
              <p className="font-semibold">{selected.scope}</p>
              <p className="detail-label mt-1">
                Operario asignado: {selected.operator} ({selected.startedAt})
              </p>

              <section>
                <h3>Resumen de verificación</h3>
                <div className="grid grid-cols-2 gap-3 mt-3">
                  <div>
                    <small className="muted">Ubicaciones contadas</small>
                    <p className="text-xl font-bold mt-1">
                      {selected.locationsCounted} / {selected.locationsTotal}
                    </p>
                  </div>
                  <div>
                    <small className="muted">Diferencia neta</small>
                    <p
                      className={`text-xl font-bold mt-1 ${selected.netDiff < 0 ? "danger" : ""}`}
                    >
                      {selected.netDiff} uds
                    </p>
                  </div>
                </div>
              </section>

              <section>
                <h3>
                  Discrepancias detectadas ({selected.discrepancies.length})
                </h3>
                {selected.discrepancies.length === 0 ? (
                  <p className="muted text-sm mt-2">
                    Todas las ubicaciones revisadas coinciden con el stock del
                    sistema.
                  </p>
                ) : (
                  <div className="space-y-3 mt-3">
                    {selected.discrepancies.map((d) => (
                      <div
                        key={`${d.sku}-${d.location}`}
                        className="py-2 border-b border-line text-sm"
                      >
                        <div className="flex justify-between">
                          <strong>{d.name}</strong>
                          <span
                            className={`font-mono font-bold ${d.diff < 0 ? "danger" : "warning"}`}
                          >
                            {d.diff > 0 ? `+${d.diff}` : d.diff} uds
                          </span>
                        </div>
                        <small className="font-mono muted block mt-1">
                          {d.sku} · Ubic. {d.location} (Sistema: {d.expected} →
                          Contado: {d.counted})
                        </small>
                      </div>
                    ))}
                  </div>
                )}
              </section>

              <div className="flex flex-wrap gap-2 mt-4">
                <Button
                  variant="primary"
                  disabled={selected.status !== "Pendiente de aprobar"}
                  onClick={() =>
                    setNotice(
                      `La aprobación de ${selected.code} aplicará un ajuste de ${selected.netDiff} uds en ${selected.warehouse} cuando el backend esté conectado.`,
                    )
                  }
                >
                  Aprobar y ajustar stock
                </Button>
                <Button
                  onClick={() =>
                    setNotice(
                      `Se asignará un segundo conteo ciego de ${selected.zone} a otro operario al conectar la API.`,
                    )
                  }
                >
                  Pedir segundo conteo
                </Button>
              </div>
            </div>
          </aside>
        )}
      </div>

      <ActionModal notice={notice} onClose={() => setNotice("")} />
    </>
  );
}
