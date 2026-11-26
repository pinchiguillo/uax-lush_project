import { OperationConfirmation } from "../components/OperationConfirmation";
import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Avatar,
  Badge,
  Button,
  Empty,
  ExportButton,
  Icon,
  Kpi,
  PageHeader,
  Pagination,
  SearchInput,
  WarehouseBadge,
  useDebouncedValue,
} from "../ui";
import {
  useWarehouse,
  useWarehouseSelector,
  selectShipmentContext,
  warehouseConsumer,
  runConsumerAction,
  normalizeSearch,
  paginateRows,
} from "../consumers/warehouse";
import { ActionModal, StatusTabs } from "../components";
import type { ShipmentStatus } from "../types";

const TABS = ["all", "Con retraso", "Pendiente", "En picking", "Empaquetado", "Expedido"];

export function Shipments() {
  const { shipmentTone, shipments, warehouses, shipmentLines, settings } = useWarehouse();
  const [params, setParams] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";

  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 150);
  const rawTab = params.get("tab");
  // Una pestaña inválida en la URL se ignora en vez de dejar la tabla vacía.
  const requestedTab = TABS.includes(rawTab as "all" | ShipmentStatus) ? (rawTab as "all" | ShipmentStatus) : null;
  const [localTab, setLocalTab] = useState<"all" | ShipmentStatus>("all");
  const tab: "all" | ShipmentStatus = requestedTab || localTab;
  const setTab = (next: "all" | ShipmentStatus) => {
    setLocalTab(next);
    if (params.has("tab")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("tab");
      setParams(nextParams, { replace: true });
    }
  };
  const [page, setPage] = useState(1);
  const selectedCode = params.get("shipment");
  const setSelectedCode = (code: string) => {
    const next = new URLSearchParams(params);
    if (code === selectedCode) next.delete("shipment"); else next.set("shipment", code);
    setParams(next, { replace: true });
  };
  const [notice, setNotice] = useState("");
  const [pendingShipment, setPendingShipment] = useState<{ code: string; status: ShipmentStatus } | null>(null);
  const confirmingShipment = shipments.find((shipment) => shipment.code === pendingShipment?.code);

  const scopedShipments = useMemo(
    () => shipments.filter((s) => scope === "all" || s.warehouse === scope),
    [shipments, scope],
  );
  const rows = useMemo(() => {
    const needle = normalizeSearch(debouncedQ);
    return scopedShipments.filter(
      (s) =>
        (tab === "all" || s.status === tab) &&
        (!needle ||
          normalizeSearch(
            `${s.code} ${s.customer} ${s.destinationCity} ${s.carrier} ${s.operator}`,
          ).includes(needle)),
    );
  }, [scopedShipments, tab, debouncedQ]);

  const paginated = useMemo(() => paginateRows(rows, page, 50), [rows, page]);
  const selected = scopedShipments.find((s) => s.code === selectedCode) ?? null;

  const context = useWarehouseSelector((state) => selectShipmentContext(state, scope, selected?.code));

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
  const totalPending = scopedShipments.filter(
    (s) => s.status === "Pendiente",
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
        <ExportButton
          filename="expediciones.csv"
          title="Órdenes de expedición y salidas"
          filters={`Almacén: ${scope === "all" ? "Todos" : scope} · Estado: ${tab === "all" ? "Todos" : tab}${debouncedQ ? ` · Búsqueda: "${debouncedQ}"` : ""}`}
          rows={() => [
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
              s.cutoff || settings.cutoff,
              s.status,
            ]),
          ]}
        />
        <Button
          variant="primary"
          disabled={totalPending === 0}
          onClick={() =>
            void runConsumerAction(
              () => warehouseConsumer.launchPickingWave(scope),
              setNotice,
            )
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
          label="Con retraso"
          value={String(totalLate)}
          note={`${context.lateSummary || "Sin expediciones con retraso"} · corte por defecto ${settings.cutoff} · ${settings.fefo ? "FEFO" : "FIFO"}`}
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
            onChange={(next) => {
              setTab(next);
              setPage(1);
            }}
            tabs={[
              { key: "all", label: "Todas", count: scopedShipments.length },
              {
                key: "Con retraso",
                label: "Con retraso",
                count: totalLate,
              },
              { key: "Pendiente", label: "Pendientes", count: totalPending },
              {
                key: "En picking",
                label: "En picking",
                count: totalPicking,
              },
              {
                key: "Empaquetado",
                label: "Empaquetadas",
                count: totalPacked,
              },
              {
                key: "Expedido",
                label: "Expedidas",
                count: totalShipped,
              },
            ]}
          />
          <div className="toolbar">
            <SearchInput
              value={q}
              onChange={(val) => {
                setQ(val);
                setPage(1);
              }}
              placeholder="Buscar pedido, cliente, destino o agencia"
            />
          </div>
          <div className="table-scroll">
            <table aria-label="Listado de expediciones">
              <thead>
                <tr>
                  <th scope="col">Expedición</th>
                  <th scope="col">Cliente / Destino</th>
                  <th scope="col">Salida</th>
                  <th scope="col">Transportista</th>
                  <th scope="col">Volumen</th>
                  <th scope="col">Estado</th>
                </tr>
              </thead>
              <tbody>
                {paginated.data.map((s) => (
                  <tr
                    key={s.code}
                    className={`cursor-pointer ${selected?.code === s.code ? "selected-row" : ""}`}
                    onClick={() => setSelectedCode(s.code)}
                  >
                    <td>
                      <button
                        type="button"
                        className="text-left"
                        aria-pressed={selected?.code === s.code}
                      >
                        <strong className="font-mono">{s.code}</strong>
                        <small>Corte {s.cutoff || settings.cutoff}</small>
                      </button>
                    </td>
                    <td>
                      <strong>{s.customer}</strong>
                      <small>{s.destinationCity}</small>
                    </td>
                    <td>
                      <WarehouseBadge code={s.warehouse} colorIndex={warehouses.find((warehouse) => warehouse.code === s.warehouse)?.n} />{" "}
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
          <Pagination
            page={paginated.page}
            pageSize={paginated.pageSize}
            total={paginated.total}
            onPageChange={setPage}
            label={`expediciones${totalLate > 0 ? ` · ${totalLate} con retraso` : ""}`}
          />
        </section>

        {selected ? (
          <aside
            className="panel detail-pane"
            aria-label="Detalle de expedición"
          >
            <div className="panel-heading">
              <div>
                <h2>{selected.code}</h2>
                <small className="font-mono subtle">
                  Hora de corte {selected.cutoff || settings.cutoff}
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
                      <WarehouseBadge code={selected.warehouse} colorIndex={warehouses.find((warehouse) => warehouse.code === selected.warehouse)?.n} />{" "}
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
                {shipmentLines[selected.code]?.length ? shipmentLines[selected.code].map((line) => (
                  <p key={line.sku}>
                    {line.sku} · {line.qty} uds
                  </p>
                )) : <p className="muted">Sin líneas</p>}
              </section>
              {selected.notes && <p className="alert">{selected.notes}</p>}

              <div className="flex flex-wrap gap-2 mt-4">
                <Button
                  variant="primary"
                  disabled={selected.status === "Expedido"}
                  onClick={() => setPendingShipment({ code: selected.code, status: selected.status })}
                >
                  {selected.status === "En picking"
                    ? "Confirmar empaquetado"
                    : selected.status === "Empaquetado"
                      ? "Confirmar carga y salida"
                      : selected.status === "Expedido"
                        ? "Expedida"
                        : "Iniciar picking"}
                </Button>
                <Button onClick={() => window.print()}>Imprimir orden</Button>
                {context.needsReplenishment && (
                  <Link className="text-link mt-2" to="/transfers/new">
                    Solicitar traspaso de reposición{" "}
                    <Icon name="arrow" size={14} />
                  </Link>
                )}
              </div>
            </div>
          </aside>
        ) : (
          <aside className="panel detail-pane"><Empty title="Ninguna expedición seleccionada" detail="Selecciona una fila para consultar su detalle." /></aside>
        )}
      </div>

      {pendingShipment && confirmingShipment && <OperationConfirmation
        key={`${pendingShipment.code}:${pendingShipment.status}`}
        title={pendingShipment.status === "En picking" ? "Confirmar empaquetado" : pendingShipment.status === "Empaquetado" ? "Confirmar carga y salida" : "Iniciar picking"}
        details={[
          { label: "Expedición", value: confirmingShipment.code },
          { label: "Origen", value: confirmingShipment.warehouse },
          { label: "Destino", value: `${confirmingShipment.customer} · ${confirmingShipment.destinationCity}` },
          { label: "Transportista", value: confirmingShipment.carrier },
          { label: "Líneas", value: String(confirmingShipment.linesCount) },
        ]}
        lines={shipmentLines[confirmingShipment.code] ?? []}
        canConfirm={confirmingShipment.status === pendingShipment.status}
        onClose={() => setPendingShipment(null)}
        onConfirm={() => warehouseConsumer.advanceShipment(confirmingShipment.code)}
      />}
      <ActionModal notice={notice} onClose={() => setNotice("")} />
    </>
  );
}
