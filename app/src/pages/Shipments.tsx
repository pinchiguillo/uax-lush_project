import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Avatar,
  Badge,
  Button,
  Empty,
  Icon,
  Kpi,
  PageHeader,
  SearchInput,
  WarehouseBadge,
  downloadCsv,
} from "@estiba/ui";
import {
  useWarehouse,
  runAction,
  recordMovement,
  normalizeSearch,
} from "../consumers/warehouse";
import { ActionModal, StatusTabs } from "../components";
import type { BadgeTone, ShipmentStatus } from "../types";

const shipmentTone: Record<ShipmentStatus, BadgeTone> = {
  "Con retraso": "danger",
  "En picking": "warning",
  Empaquetado: "primary",
  Pendiente: "neutral",
  Expedido: "success",
};

export function Shipments() {
  const { shipments, warehouses, shipmentLines } = useWarehouse();
  const [params] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";

  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"all" | ShipmentStatus>("all");
  const [selectedCode, setSelectedCode] = useState(shipments[0]?.code || "");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const scopedShipments = shipments.filter(
    (s) => scope === "all" || s.warehouse === scope,
  );
  const rows = scopedShipments.filter(
    (s) =>
      (tab === "all" || s.status === tab) &&
      normalizeSearch(
        `${s.code} ${s.customer} ${s.destinationCity} ${s.carrier} ${s.operator}`,
      ).includes(normalizeSearch(q)),
  );
  const selected = rows.find((s) => s.code === selectedCode) || rows[0];

  const totalShipped = scopedShipments.filter(
    (s) => s.status === "Expedido",
  ).length;
  const totalPacked = scopedShipments.filter(
    (s) => s.status === "Empaquetado",
  ).length;
  const totalPicking = scopedShipments.filter(
    (s) => s.status === "En picking",
  ).length;
  const totalLate = scopedShipments.filter(
    (s) => s.status === "Con retraso",
  ).length;

  return (
    <>
      <PageHeader
        title="Expediciones"
        subtitle={
          scope === "all"
            ? "Preparación de pedidos, carga en muelles de salida y cumplimiento de hora de corte"
            : `Salidas y preparación de pedidos en ${scope}`
        }
      >
        <Button
          icon="download"
          onClick={() =>
            downloadCsv("expediciones.csv", [
              [
                "Expedición",
                "Cliente",
                "Destino",
                "Almacén",
                "Muelle",
                "Transportista",
                "Corte",
                "Estado",
              ],
              ...rows.map((s) => [
                s.code,
                s.customer,
                s.destinationCity,
                s.warehouse,
                s.dock,
                s.carrier,
                s.cutoff,
                s.status,
              ]),
            ])
          }
        >
          Exportar
        </Button>
        <Button
          variant="primary"
          onClick={() =>
            runAction((d) => {
              d.shipments
                .filter(
                  (s) =>
                    (scope === "all" || s.warehouse === scope) &&
                    s.status === "Pendiente",
                )
                .forEach((s) => {
                  s.status = "En picking";
                });
            }, setNotice)
          }
        >
          Lanzar ola de picking
        </Button>
      </PageHeader>

      <div className="kpi-grid">
        <Kpi
          label="Expedidas"
          value={String(totalShipped)}
          note="En ruta o cargadas en camión"
        />
        <Kpi
          label="Con retraso (corte 13:00)"
          value={String(totalLate)}
          note="Mayor concentración en MAD-01 y SVQ-04"
          warning
        />
        <Kpi
          label="Empaquetadas en muelle"
          value={String(totalPacked)}
          note="Listas para lectura de carga"
        />
        <Kpi
          label="En picking activo"
          value={String(totalPicking)}
          note="Asignadas a operarios en planta"
        />
      </div>

      <div className="detail-layout">
        <section className="panel">
          <StatusTabs
            active={tab}
            onChange={setTab}
            tabs={[
              { key: "all", label: "Todas", count: scopedShipments.length },
              {
                key: "Con retraso",
                label: "Con retraso",
                count: scopedShipments.filter((s) => s.status === "Con retraso")
                  .length,
              },
              {
                key: "En picking",
                label: "En picking",
                count: scopedShipments.filter((s) => s.status === "En picking")
                  .length,
              },
              {
                key: "Empaquetado",
                label: "Empaquetadas",
                count: scopedShipments.filter((s) => s.status === "Empaquetado")
                  .length,
              },
              {
                key: "Expedido",
                label: "Expedidas",
                count: scopedShipments.filter((s) => s.status === "Expedido")
                  .length,
              },
            ]}
          />
          <div className="toolbar">
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Buscar pedido, cliente, destino o agencia"
            />
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Expedición</th>
                  <th>Cliente / Destino</th>
                  <th>Salida</th>
                  <th>Transportista</th>
                  <th>Volumen</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((s) => (
                  <tr
                    key={s.code}
                    className={selected?.code === s.code ? "selected-row" : ""}
                  >
                    <td>
                      <button
                        type="button"
                        className="text-left"
                        onClick={() => setSelectedCode(s.code)}
                      >
                        <strong className="font-mono">{s.code}</strong>
                        <small>Corte {s.cutoff}</small>
                      </button>
                    </td>
                    <td>
                      <strong>{s.customer}</strong>
                      <small>{s.destinationCity}</small>
                    </td>
                    <td>
                      <WarehouseBadge code={s.warehouse} />{" "}
                      <span className="font-mono">{s.dock}</span>
                    </td>
                    <td>
                      <span>{s.carrier}</span>
                      <small>{s.service}</small>
                    </td>
                    <td>
                      <strong>
                        {s.pallets} palés · {s.units} uds
                      </strong>
                      <small>
                        {s.linesCount} líneas · {s.weightKg} kg
                      </small>
                    </td>
                    <td>
                      <Badge tone={shipmentTone[s.status]}>{s.status}</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && <Empty />}
          <div className="table-footer">
            <span>
              Mostrando {rows.length} expediciones representativas
              {totalLate > 0 ? ` · ${totalLate} con retraso` : ""}
            </span>
          </div>
        </section>

        {selected && (
          <aside
            className="panel detail-pane"
            aria-label="Detalle de expedición"
          >
            <div className="panel-heading">
              <div>
                <h2>{selected.code}</h2>
                <small className="font-mono subtle">
                  Hora de corte {selected.cutoff}
                </small>
              </div>
              <Badge tone={shipmentTone[selected.status]}>
                {selected.status}
              </Badge>
            </div>
            <div className="detail-body">
              <p className="font-semibold">{selected.customer}</p>
              <p className="detail-label mt-1">{selected.destinationCity}</p>

              <section>
                <h3>Datos de carga y transporte</h3>
                <dl className="mt-3 space-y-3">
                  <div className="flex justify-between">
                    <dt className="muted">Almacén y muelle</dt>
                    <dd>
                      <WarehouseBadge code={selected.warehouse} />{" "}
                      <span className="font-mono">{selected.dock}</span>
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Agencia</dt>
                    <dd>{selected.carrier}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Servicio</dt>
                    <dd>{selected.service}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Carga total</dt>
                    <dd>
                      {selected.pallets} palés ({selected.weightKg} kg)
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Responsable</dt>
                    <dd className="flex items-center gap-2">
                      <Avatar name={selected.operator} />
                      {selected.operator}
                    </dd>
                  </div>
                </dl>
              </section>

              <section>
                <h3>Artículos de la orden</h3>
                {shipmentLines[selected.code]?.map((line) => (
                  <p key={line.sku}>
                    {line.sku} · {line.qty} uds
                  </p>
                ))}
              </section>
              {selected.notes && <p className="alert">{selected.notes}</p>}

              <div className="flex flex-wrap gap-2 mt-4">
                <Button
                  variant="primary"
                  disabled={selected.status === "Expedido" || busy}
                  onClick={async () => {
                    if (busy) return;
                    setBusy(true);
                    try {
                      await runAction((d) => {
                        const s = d.shipments.find(
                          (s) => s.code === selected.code,
                        )!;
                        if (s.status === "Expedido")
                          throw Error("La orden ya está expedida.");
                        if (s.status === "En picking") {
                          s.status = "Empaquetado";
                          return;
                        }
                        if (s.status !== "Empaquetado") {
                          s.status = "En picking";
                          return;
                        }
                        const lines = d.shipmentLines[s.code];
                        if (!lines?.length)
                          throw Error(
                            "La orden no contiene líneas de artículos.",
                          );
                        for (const line of lines) {
                          const item = d.items.find(
                            (i) =>
                              i.sku === line.sku && i.warehouse === s.warehouse,
                          );
                          recordMovement(d, {
                            sku: line.sku,
                            warehouse: s.warehouse,
                            itemName: item?.name || "",
                            type: "Expedición",
                            qty: -line.qty,
                            origin: item?.loc || "",
                            destination: s.destinationCity,
                            note: s.code,
                          });
                        }
                        s.status = "Expedido";
                      }, setNotice);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {selected.status === "En picking"
                    ? "Confirmar empaquetado"
                    : selected.status === "Empaquetado" ||
                        selected.status === "Expedido"
                      ? "Confirmar carga y salida"
                      : "Iniciar picking"}
                </Button>
                <Button onClick={() => window.print()}>Imprimir orden</Button>
                {selected.warehouse === "SVQ-04" && (
                  <Link className="text-link mt-2" to="/transfers/new">
                    Solicitar traspaso de reposición{" "}
                    <Icon name="arrow" size={14} />
                  </Link>
                )}
              </div>
            </div>
          </aside>
        )}
      </div>

      <ActionModal notice={notice} onClose={() => setNotice("")} />
    </>
  );
}
