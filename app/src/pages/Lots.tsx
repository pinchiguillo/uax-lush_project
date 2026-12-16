import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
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
  warehouseConsumer,
  runConsumerAction,
  normalizeSearch,
  paginateRows,
} from "../consumers/warehouse";
import { ActionModal, StatusTabs } from "../components";
import { OperationConfirmation } from "../components/OperationConfirmation";

const dias = (n: number) => `${n} ${n === 1 ? "día" : "días"}`;

export function Lots() {
  const { statusMeta, lots, warehouses, operationalPolicy, settings, loading, error: loadError } = useWarehouse();
  const [params, setParams] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";

  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 150);
  const requestedTab = params.get("tab");
  const [localTab, setLocalTab] = useState<
    "all" | "expiring" | "cold" | "blocked"
  >("all");
  const tab: "all" | "expiring" | "cold" | "blocked" =
    requestedTab === "expiring" ||
    requestedTab === "cold" ||
    requestedTab === "blocked" ||
    requestedTab === "all"
      ? requestedTab
      : localTab;
  const setTab = (next: "all" | "expiring" | "cold" | "blocked") => {
    setLocalTab(next);
    if (params.has("tab")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("tab");
      setParams(nextParams, { replace: true });
    }
  };
  const [page, setPage] = useState(1);
  const [selectedLot, setSelectedLot] = useState<string | null>(null);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [confirmWithdraw, setConfirmWithdraw] = useState(false);

  const scopedLots = useMemo(
    () => lots.filter((l) => scope === "all" || l.warehouse === scope),
    [lots, scope],
  );

  const rows = useMemo(() => {
    const needle = normalizeSearch(debouncedQ);
    return scopedLots
      .filter(
      (l) =>
        (tab === "all" ||
          (tab === "expiring" &&
            (l.status === "urgent" || l.status === "warning")) ||
          (tab === "cold" && l.coldChain) ||
          (tab === "blocked" && l.status === "blocked")) &&
        (!needle ||
          normalizeSearch(
            `${l.lot} ${l.sku} ${l.itemName} ${l.location} ${l.supplier}`,
          ).includes(needle)),
      )
      .sort((a, b) => a.daysLeft - b.daysLeft);
  }, [scopedLots, tab, debouncedQ]);

  const paginated = useMemo(() => paginateRows(rows, page, 50), [rows, page]);

  const selected = useMemo(
    () => (selectedLot ? rows.find((l) => l.lot === selectedLot) || null : null),
    [rows, selectedLot],
  );

  const canAssign =
    !!selected &&
    selected.status !== "blocked" &&
    selected.qty > selected.reserved &&
    selected.daysLeft >= 0;

  return (
    <>
      <PageHeader
        title="Lotes y caducidad"
        subtitle={
          scope === "all"
            ? `Control ${settings.fefo ? "FEFO" : "FIFO"} y trazabilidad sanitaria`
            : `Control de lotes en ${scope}`
        }
      >
        <ExportButton
          filename="lotes-caducidad.csv"
          title="Control de lotes y fechas de caducidad"
          filters={`Almacén: ${scope === "all" ? "Todos" : scope} · Pestaña: ${{ all: "Todos", expiring: "Próximos a caducar", cold: "Cámara de frío", blocked: "Bloqueados" }[tab]}${debouncedQ ? ` · Búsqueda: "${debouncedQ}"` : ""}`}
          rows={() => [
            [
              "Lote",
              "SKU",
              "Artículo",
              "Almacén",
              "Ubicación",
              "Cantidad",
              "Caducidad",
              "Días restantes",
            ],
            ...rows.map((l) => [
              l.lot,
              l.sku,
              l.itemName,
              l.warehouse,
              l.location,
              String(l.qty),
              l.expiryDate,
              String(l.daysLeft),
            ]),
          ]}
        />
        <Button
          variant="primary"
          disabled={busy}
          onClick={async () => {
            if (busy) return;
            setBusy(true);
            try {
              await runConsumerAction(
                () => warehouseConsumer.prioritizeFefo(scope),
                setNotice,
              );
            } finally {
              setBusy(false);
            }
          }}
        >
          Priorizar salida FEFO
        </Button>
      </PageHeader>

      {loadError && (
        <p role="alert" className="alert mb-4">
          {loadError}
        </p>
      )}
      <div className="kpi-grid">
        <Kpi
          label={`Caducan en ≤ ${settings.urgentExpiryDays} días`}
          value={String(
            scopedLots.filter((l) => l.status === "urgent").length,
          )}
          note="En los almacenes seleccionados"
          warning
        />
        <Kpi
          label={`Caducan en ${settings.urgentExpiryDays + 1}–${settings.warningExpiryDays} días`}
          value={String(
            scopedLots.filter((l) => l.status === "warning").length,
          )}
          note="En los almacenes seleccionados"
          warning
        />
        <Kpi
          label="Lotes bloqueados"
          value={String(
            scopedLots.filter((l) => l.status === "blocked").length,
          )}
          note="En los almacenes seleccionados"
          warning
        />
        <Kpi
          label="Unidades asignadas a picking"
          value={String(scopedLots.reduce((n, l) => n + l.reserved, 0))}
          note="En los almacenes seleccionados"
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
              { key: "all", label: "Todos", count: scopedLots.length },
              {
                key: "expiring",
                label: "Próximos a caducar",
                count: scopedLots.filter(
                  (l) => l.status === "urgent" || l.status === "warning",
                ).length,
              },
              {
                key: "cold",
                label: "Cámara de frío",
                count: scopedLots.filter((l) => l.coldChain).length,
              },
              {
                key: "blocked",
                label: "Bloqueados",
                count: scopedLots.filter((l) => l.status === "blocked").length,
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
              placeholder="Buscar lote, artículo, SKU o proveedor"
            />
          </div>
          {loading ? (
            <p className="p-6 muted" role="status">
              Cargando lotes…
            </p>
          ) : (
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Lote</th>
                  <th>Artículo</th>
                  <th>Ubicación</th>
                  <th>Disponible</th>
                  <th>Caducidad</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {paginated.data.map((l) => (
                  <tr
                    key={l.lot}
                    className={`cursor-pointer ${selected?.lot === l.lot ? "selected-row" : ""}`}
                    onClick={() =>
                      setSelectedLot((prev) => (prev === l.lot ? null : l.lot))
                    }
                  >
                    <td>
                      <button
                        type="button"
                        className="text-left"
                        aria-pressed={selected?.lot === l.lot}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedLot((prev) =>
                            prev === l.lot ? null : l.lot,
                          );
                        }}
                      >
                        <strong className="font-mono">{l.lot}</strong>
                        <small>{l.supplier}</small>
                      </button>
                    </td>
                    <td>
                      <strong>{l.itemName}</strong>
                      <small className="font-mono">
                        {l.sku} · {l.category}
                      </small>
                    </td>
                    <td>
                      <WarehouseBadge code={l.warehouse} colorIndex={warehouses.find((warehouse) => warehouse.code === l.warehouse)?.n} />{" "}
                      <span className="font-mono">{l.location}</span>
                      <small>{l.zone}</small>
                    </td>
                    <td>
                      <strong>{l.qty - l.reserved} uds</strong>
                      <small>{l.reserved} reservadas · {l.qty} totales</small>
                    </td>
                    <td>
                      <strong>{l.expiryDate}</strong>
                      <small
                        className={
                          l.daysLeft < 0
                            ? "danger"
                            : l.daysLeft <= settings.urgentExpiryDays
                              ? "warning"
                              : ""
                        }
                      >
                        {l.daysLeft < 0
                          ? `Vencido hace ${dias(-l.daysLeft)}`
                          : l.daysLeft === 0
                            ? "Caduca hoy"
                            : `${l.daysLeft === 1 ? "Queda" : "Quedan"} ${dias(l.daysLeft)}`}
                      </small>
                    </td>
                    <td>
                      <Badge tone={statusMeta[l.status].tone}>
                        {statusMeta[l.status].label}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          )}
          {!loading && rows.length === 0 && <Empty />}
          <Pagination
            page={paginated.page}
            pageSize={paginated.pageSize}
            total={paginated.total}
            onPageChange={setPage}
            label="lotes · Ordenados por fecha de caducidad"
          />
        </section>

        {selected ? (
          <aside className="panel detail-pane" aria-label="Detalle de lote">
            <div className="panel-heading">
              <div>
                <h2>{selected.lot}</h2>
                <small className="font-mono subtle">{selected.sku}</small>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={statusMeta[selected.status].tone}>
                  {statusMeta[selected.status].label}
                </Badge>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Cerrar detalle"
                  onClick={() => setSelectedLot(null)}
                >
                  <Icon name="close" size={14} />
                </button>
              </div>
            </div>
            <div className="detail-body">
              <p className="font-semibold">{selected.itemName}</p>
              <p className="detail-label mt-1">
                Proveedor: {selected.supplier}
              </p>

              <section>
                <h3>Estado de conservación</h3>
                <dl className="mt-3 space-y-3">
                  <div className="flex justify-between">
                    <dt className="muted">Almacén y zona</dt>
                    <dd>
                      <WarehouseBadge code={selected.warehouse} colorIndex={warehouses.find((warehouse) => warehouse.code === selected.warehouse)?.n} />{" "}
                      {selected.zone}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Ubicación</dt>
                    <dd className="font-mono">{selected.location}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Entrada del lote</dt>
                    <dd>{selected.receivedDate}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Fecha de caducidad</dt>
                    <dd className="font-semibold">{selected.expiryDate}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Cadena de frío</dt>
                    <dd>
                      {selected.coldChain
                        ? operationalPolicy.coldStorageDescription
                        : "Ambiente seco"}
                    </dd>
                  </div>
                </dl>
              </section>

              {selected.daysLeft <= settings.urgentExpiryDays && selected.daysLeft >= 0 && canAssign && (
                <p className="alert">
                  Este lote caduca {selected.daysLeft === 0 ? "hoy" : `en ${dias(selected.daysLeft)}`}. Debe asignarse a
                  las próximas órdenes de picking antes que cualquier otro lote.
                </p>
              )}

              <div className="flex flex-wrap gap-2 mt-4">
                <Button
                  variant="primary"
                  disabled={busy || !canAssign}
                  onClick={async () => {
                    if (busy) return;
                    setBusy(true);
                    try {
                      await runConsumerAction(
                        () =>
                          warehouseConsumer.assignLotToPicking(selected.id, selected.warehouse),
                        setNotice,
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Asignar a picking hoy
                </Button>
                {selected.assignmentId && (
                  <Button
                    disabled={busy}
                    onClick={async () => {
                      if (busy) return;
                      setBusy(true);
                      try {
                        await runConsumerAction(
                          () => warehouseConsumer.releaseLotAssignment(selected.assignmentId!),
                          setNotice,
                        );
                      } finally {
                        setBusy(false);
                      }
                    }}
                  >
                    Liberar reserva
                  </Button>
                )}
                <Button
                  disabled={busy || selected.qty === 0}
                  onClick={async () => {
                    // La retirada borra el stock: se confirma antes.
                    if (selected.status === "blocked") {
                      setConfirmWithdraw(true);
                      return;
                    }
                    if (busy) return;
                    setBusy(true);
                    try {
                      await runConsumerAction(
                        () =>
                          warehouseConsumer.blockOrWithdrawLotItem(
                            selected.id,
                            selected.warehouse,
                          ),
                        setNotice,
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {selected.status === "blocked"
                    ? "Gestionar retirada"
                    : "Bloquear lote"}
                </Button>
                <Link
                  className="text-link mt-2"
                  to={`/map?warehouse=${selected.warehouse}&location=${selected.location}`}
                >
                  Ver ubicación en el mapa <Icon name="arrow" size={14} />
                </Link>
              </div>
            </div>
          </aside>
        ) : (
          <aside className="panel detail-pane" aria-label="Detalle de lote">
            <Empty
              title="Ningún lote seleccionado"
              detail="Pulsa sobre un lote de la tabla para consultar su trazabilidad sanitaria, cadena de frío y acciones FEFO."
            />
          </aside>
        )}
      </div>

      {confirmWithdraw && selected && (
        <OperationConfirmation
          title="Confirmar retirada del lote"
          details={[
            { label: "Lote", value: selected.lot },
            { label: "Almacén", value: selected.warehouse },
            { label: "Ubicación", value: selected.location },
          ]}
          lines={[{ sku: selected.sku, qty: selected.qty }]}
          onClose={() => setConfirmWithdraw(false)}
          onConfirm={() => warehouseConsumer.blockOrWithdrawLotItem(selected.id, selected.warehouse)}
        />
      )}
      <ActionModal notice={notice} onClose={() => setNotice("")} />
    </>
  );
}
