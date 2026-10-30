import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Avatar,
  Badge,
  Button,
  Empty,
  Icon,
  Kpi,
  Modal,
  PageHeader,
  SearchInput,
  WarehouseBadge,
  downloadCsv,
} from "@estiba/ui";
import { movements, warehouses } from "../data";
import { ActionModal, StatusTabs } from "../components";
import type { BadgeTone, MovementType } from "../types";

const movementTone: Record<MovementType, BadgeTone> = {
  Recepción: "success",
  Expedición: "primary",
  Traspaso: "neutral",
  Ajuste: "danger",
  Reubicación: "warning",
};

export function Movements() {
  const [params] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";

  const [q, setQ] = useState("");
  const [typeFilter, setTypeFilter] = useState<"all" | MovementType>("all");
  const [selectedId, setSelectedId] = useState(movements[0].id);
  const [notice, setNotice] = useState("");
  const [adjustModal, setAdjustModal] = useState(false);

  const scopedMovements = movements.filter(
    (m) => scope === "all" || m.warehouse === scope,
  );
  const rows = scopedMovements.filter(
    (m) =>
      (typeFilter === "all" || m.type === typeFilter) &&
      `${m.id} ${m.sku} ${m.itemName} ${m.operator} ${m.reference} ${m.origin} ${m.destination}`
        .toLowerCase()
        .includes(q.toLowerCase()),
  );
  const selected = rows.find((r) => r.id === selectedId) || rows[0] || movements[0];

  return (
    <>
      <PageHeader
        title="Movimientos"
        subtitle={
          scope === "all"
            ? "Registro trazable de entradas, salidas, reubicaciones y ajustes en los 4 almacenes"
            : `Historial operativo del almacén ${scope}`
        }
      >
        <Button
          icon="download"
          onClick={() =>
            downloadCsv("movimientos.csv", [
              [
                "Código",
                "Hora",
                "Almacén",
                "Tipo",
                "SKU",
                "Artículo",
                "Cantidad",
                "Origen",
                "Destino",
                "Operario",
                "Referencia",
              ],
              ...rows.map((m) => [
                m.id,
                m.time,
                m.warehouse,
                m.type,
                m.sku,
                m.itemName,
                String(m.qty),
                m.origin,
                m.destination,
                m.operator,
                m.reference,
              ]),
            ])
          }
        >
          Exportar
        </Button>
        <Button
          icon="plus"
          variant="primary"
          onClick={() => setAdjustModal(true)}
        >
          Registrar movimiento
        </Button>
      </PageHeader>

      <div className="kpi-grid">
        <Kpi
          label="Movimientos de hoy"
          value="184"
          note="68 recepciones y reubicaciones · 116 salidas"
        />
        <Kpi
          label="Unidades movidas"
          value="4.920"
          note="+11 % frente a la media del viernes"
        />
        <Kpi
          label="Reubicaciones internas"
          value="31"
          note="14 reposiciones automáticas a picking"
        />
        <Kpi
          label="Ajustes de inventario"
          value="3"
          note="−16 uds netas (1 pendiente de aprobar)"
          warning
        />
      </div>

      <div className="detail-layout">
        <section className="panel">
          <StatusTabs
            active={typeFilter}
            onChange={setTypeFilter}
            tabs={[
              { key: "all", label: "Todos", count: scopedMovements.length },
              {
                key: "Recepción",
                label: "Recepciones",
                count: scopedMovements.filter((m) => m.type === "Recepción")
                  .length,
              },
              {
                key: "Expedición",
                label: "Expediciones",
                count: scopedMovements.filter((m) => m.type === "Expedición")
                  .length,
              },
              {
                key: "Traspaso",
                label: "Traspasos",
                count: scopedMovements.filter((m) => m.type === "Traspaso")
                  .length,
              },
              {
                key: "Reubicación",
                label: "Reubicaciones",
                count: scopedMovements.filter((m) => m.type === "Reubicación")
                  .length,
              },
              {
                key: "Ajuste",
                label: "Ajustes",
                count: scopedMovements.filter((m) => m.type === "Ajuste")
                  .length,
              },
            ]}
          />
          <div className="toolbar">
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Buscar por código, SKU, operario o documento"
            />
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Hora / Código</th>
                  <th>Tipo</th>
                  <th>Artículo</th>
                  <th>Recorrido</th>
                  <th>Cantidad</th>
                  <th>Operario</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr
                    key={m.id}
                    className={selected?.id === m.id ? "selected-row" : ""}
                  >
                    <td>
                      <button
                        type="button"
                        className="text-left"
                        onClick={() => setSelectedId(m.id)}
                      >
                        <strong className="font-mono">{m.id}</strong>
                        <small>{m.time}</small>
                      </button>
                    </td>
                    <td>
                      <Badge tone={movementTone[m.type]}>{m.type}</Badge>
                      <small className="font-mono">{m.reference}</small>
                    </td>
                    <td>
                      <strong>{m.itemName}</strong>
                      <small className="font-mono">{m.sku}</small>
                    </td>
                    <td>
                      <WarehouseBadge code={m.warehouse} />{" "}
                      <span className="font-mono text-xs">
                        {m.origin} → {m.destination}
                      </span>
                    </td>
                    <td>
                      <strong
                        className={
                          m.qty < 0
                            ? "danger"
                            : m.type === "Recepción"
                              ? "success"
                              : ""
                        }
                      >
                        {m.qty > 0 && m.type !== "Reubicación" ? `+${m.qty}` : m.qty}{" "}
                        uds
                      </strong>
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <Avatar name={m.operator} />
                        <span>{m.operator}</span>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && <Empty />}
          <div className="table-footer">
            <span>{rows.length} movimientos en la vista actual</span>
            <span>Trazabilidad completa por lote y ubicación</span>
          </div>
        </section>

        {selected && (
          <aside className="panel detail-pane" aria-label="Detalle del movimiento">
            <div className="panel-heading">
              <div>
                <h2>{selected.id}</h2>
                <small className="font-mono subtle">
                  {selected.date} · {selected.time}
                </small>
              </div>
              <Badge tone={movementTone[selected.type]}>{selected.type}</Badge>
            </div>
            <div className="detail-body">
              <div className="flex items-center justify-between">
                <WarehouseBadge code={selected.warehouse} />
                <span className="font-mono text-xs muted">
                  Doc. {selected.reference}
                </span>
              </div>

              <section>
                <h3>Artículo afectado</h3>
                <p className="font-semibold mt-2">{selected.itemName}</p>
                <p className="font-mono text-xs muted mt-1">
                  SKU {selected.sku}
                  {selected.lot ? ` · Lote ${selected.lot}` : ""}
                </p>
                <div className="mt-3">
                  <Link
                    className="text-link"
                    to={`/inventory?warehouse=${selected.warehouse}&item=${selected.sku}`}
                  >
                    Ver ficha en inventario <Icon name="arrow" size={14} />
                  </Link>
                </div>
              </section>

              <section>
                <h3>Trazabilidad de ubicación</h3>
                <dl className="mt-3 space-y-3">
                  <div className="flex justify-between">
                    <dt className="muted">Origen</dt>
                    <dd className="font-mono">{selected.origin}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Destino</dt>
                    <dd className="font-mono">{selected.destination}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Variación / Cantidad</dt>
                    <dd className="font-bold">
                      {selected.qty > 0 && selected.type !== "Reubicación"
                        ? `+${selected.qty}`
                        : selected.qty}{" "}
                      uds
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Registrado por</dt>
                    <dd>{selected.operator}</dd>
                  </div>
                </dl>
              </section>

              {selected.note && (
                <section>
                  <h3>Observaciones</h3>
                  <p className="muted text-sm mt-2">{selected.note}</p>
                </section>
              )}

              <div className="flex flex-wrap gap-2 mt-4">
                <Link
                  className="btn"
                  to={`/map?warehouse=${selected.warehouse}`}
                >
                  Ver en mapa
                </Link>
                <Button
                  onClick={() =>
                    setNotice(
                      `El justificante del movimiento ${selected.id} se generará cuando el servicio documental esté conectado.`,
                    )
                  }
                >
                  Imprimir justificante
                </Button>
              </div>
            </div>
          </aside>
        )}
      </div>

      {adjustModal && (
        <Modal
          title="Registrar movimiento o reubicación"
          onClose={() => setAdjustModal(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setAdjustModal(false);
              setNotice(
                "El movimiento no se ha guardado. La grabación de movimientos y ajustes requiere el servicio de inventario del backend.",
              );
            }}
          >
            <label className="form-field">
              Tipo de operación
              <select defaultValue="Reubicación">
                <option>Reubicación interna</option>
                <option>Ajuste por rotura o merma</option>
                <option>Reposición a picking</option>
              </select>
            </label>
            <label className="form-field">
              SKU del artículo
              <input required placeholder="p. ej. CJ-6040-DC" />
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="form-field">
                Ubicación origen
                <input required placeholder="03-12-C" />
              </label>
              <label className="form-field">
                Ubicación destino
                <input required placeholder="PK-02-04" />
              </label>
            </div>
            <label className="form-field">
              Cantidad (unidades)
              <input required type="number" min="1" defaultValue={10} />
            </label>
            <label className="form-field">
              Motivo / Observaciones
              <textarea placeholder="Detalla el motivo si se trata de un ajuste de stock" />
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" onClick={() => setAdjustModal(false)}>
                Cancelar
              </Button>
              <Button variant="primary" type="submit">
                Confirmar en demo
              </Button>
            </div>
          </form>
        </Modal>
      )}

      <ActionModal notice={notice} onClose={() => setNotice("")} />
    </>
  );
}
