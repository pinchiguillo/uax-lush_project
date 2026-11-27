import { OperationForm } from "../components/OperationForm";
import { OperationConfirmation } from "../components/OperationConfirmation";
import { useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Avatar,
  Badge,
  Button,
  Empty,
  ExportButton,
  Kpi,
  Modal,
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
import type { ReceiptStatus } from "../types";

const TABS = ["all", "En descarga", "Control de calidad", "Programada", "Incidencia", "Confirmada"];

export function Receipts() {
  const { receiptTone, receipts, warehouses } = useWarehouse();
  const [params, setParams] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";

  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 150);
  const rawTab = params.get("tab");
  // Una pestaña inválida en la URL se ignora en vez de dejar la tabla vacía.
  const requestedTab = TABS.includes(rawTab as "all" | ReceiptStatus) ? (rawTab as "all" | ReceiptStatus) : null;
  const requestedAction = params.get("action");
  const [localTab, setLocalTab] = useState<"all" | ReceiptStatus>("all");
  const tab: "all" | ReceiptStatus = requestedTab || localTab;
  const setTab = (next: "all" | ReceiptStatus) => {
    setLocalTab(next);
    if (params.has("tab")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("tab");
      setParams(nextParams, { replace: true });
    }
  };
  const [page, setPage] = useState(1);
  const selectedCode = params.get("receipt");
  const setSelectedCode = (code: string) => {
    const next = new URLSearchParams(params);
    if (code === selectedCode) next.delete("receipt"); else next.set("receipt", code);
    setParams(next, { replace: true });
  };
  const [notice, setNotice] = useState("");
  const [localCreating, setLocalCreating] = useState(false);
  const creating = localCreating || requestedAction === "create";
  const setCreating = (next: boolean) => {
    setLocalCreating(next);
    if (!next && params.has("action")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("action");
      setParams(nextParams, { replace: true });
    }
  };
  const [busy, setBusy] = useState(false);
  const [confirmingCode, setConfirmingCode] = useState<string | null>(null);
  const [incidentReason, setIncidentReason] = useState<string | null>(null);

  const scopedReceipts = useMemo(
    () => receipts.filter((r) => scope === "all" || r.warehouse === scope),
    [receipts, scope],
  );
  const rows = useMemo(() => {
    const needle = normalizeSearch(debouncedQ);
    return scopedReceipts.filter(
      (r) =>
        (tab === "all" || r.status === tab) &&
        (!needle ||
          normalizeSearch(
            `${r.code} ${r.supplier} ${r.asn} ${r.dock} ${r.operator}`,
          ).includes(needle)),
    );
  }, [scopedReceipts, tab, debouncedQ]);

  const paginated = useMemo(() => paginateRows(rows, page, 50), [rows, page]);
  const confirmingReceipt = receipts.find((r) => r.code === confirmingCode);
  const selected = scopedReceipts.find((r) => r.code === selectedCode) ?? null;

  return (
    <>
      <PageHeader
        title="Recepciones"
        subtitle={
          scope === "all"
            ? "Recepciones en muelles de entrada"
            : `Muelles de entrada y descargas en ${scope}`
        }
      >
        <ExportButton
          filename="recepciones.csv"
          title="Órdenes de recepción y descargas"
          filters={`Almacén: ${scope === "all" ? "Todos" : scope} · Estado: ${tab === "all" ? "Todos" : tab}${debouncedQ ? ` · Búsqueda: "${debouncedQ}"` : ""}`}
          rows={() => [
            [
              "Recepción",
              "Proveedor",
              "Almacén",
              "Muelle",
              "Estado",
              "Albarán",
              "Transportista",
              "Responsable",
              "Previsión",
              "Palés recibidos",
              "Palés esperados",
              "Unidades recibidas",
              "Unidades esperadas",
            ],
            ...rows.map((r) => [
              r.code,
              r.supplier,
              r.warehouse,
              r.dock,
              r.status,
              r.asn,
              r.carrier,
              r.operator,
              r.eta,
              String(r.palletsReceived),
              String(r.palletsExpected),
              String(r.unitsReceived),
              String(r.unitsExpected),
            ]),
          ]}
        />
        <Button icon="plus" variant="primary" onClick={() => setCreating(true)}>
          Nueva recepción
        </Button>
      </PageHeader>

      <div className="kpi-grid">
        <Kpi
          label="Recepciones registradas"
          value={String(scopedReceipts.length)}
          note="Según el filtro de almacén"
        />
        <Kpi
          label="En descarga y control"
          value={String(
            scopedReceipts.filter((r) =>
              ["En descarga", "Control de calidad"].includes(r.status),
            ).length,
          )}
          note="En descarga o control de calidad"
        />
        <Kpi
          label="Palés recibidos"
          value={`${scopedReceipts.reduce((n, r) => n + r.palletsReceived, 0)} / ${scopedReceipts.reduce((n, r) => n + r.palletsExpected, 0)}`}
          note="Recibidos / esperados"
        />
        <Kpi
          label="Con incidencia"
          value={String(
            scopedReceipts.filter((r) => r.status === "Incidencia").length,
          )}
          note="Estado Incidencia"
          warning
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
              { key: "all", label: "Todas", count: scopedReceipts.length },
              {
                key: "En descarga",
                label: "En descarga",
                count: scopedReceipts.filter((r) => r.status === "En descarga")
                  .length,
              },
              {
                key: "Control de calidad",
                label: "Control de calidad",
                count: scopedReceipts.filter(
                  (r) => r.status === "Control de calidad",
                ).length,
              },
              {
                key: "Programada",
                label: "Programadas",
                count: scopedReceipts.filter((r) => r.status === "Programada")
                  .length,
              },
              {
                key: "Incidencia",
                label: "Incidencias",
                count: scopedReceipts.filter((r) => r.status === "Incidencia")
                  .length,
              },
              {
                key: "Confirmada",
                label: "Confirmadas",
                count: scopedReceipts.filter((r) => r.status === "Confirmada")
                  .length,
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
              placeholder="Buscar recepción, proveedor, albarán o muelle"
            />
          </div>
          <div className="table-scroll">
            <table aria-label="Listado de recepciones">
              <thead>
                <tr>
                  <th scope="col">Recepción</th>
                  <th scope="col">Proveedor</th>
                  <th scope="col">Almacén / Muelle</th>
                  <th scope="col">Progreso (palés)</th>
                  <th scope="col">Responsable</th>
                  <th scope="col">Estado</th>
                </tr>
              </thead>
              <tbody>
                {paginated.data.map((r) => (
                  <tr
                    key={r.code}
                    className={`cursor-pointer ${selected?.code === r.code ? "selected-row" : ""}`}
                    onClick={() => setSelectedCode(r.code)}
                  >
                    <td>
                      <button
                        type="button"
                        className="text-left"
                        aria-pressed={selected?.code === r.code}
                      >
                        <strong className="font-mono">{r.code}</strong>
                        <small>{r.eta}</small>
                      </button>
                    </td>
                    <td>
                      <strong>{r.supplier}</strong>
                      <small className="font-mono">
                        {r.asn} · {r.carrier}
                      </small>
                    </td>
                    <td>
                      <WarehouseBadge code={r.warehouse} colorIndex={warehouses.find((warehouse) => warehouse.code === r.warehouse)?.n} />{" "}
                      <span className="font-mono">{r.dock}</span>
                    </td>
                    <td>
                      {r.palletsReceived} / {r.palletsExpected} palés
                      <div className="capacity">
                        <span
                          style={{
                            width: `${r.palletsExpected > 0 ? Math.min(100, (100 * r.palletsReceived) / r.palletsExpected) : 0}%`,
                            background:
                              r.status === "Incidencia"
                                ? "var(--danger)"
                                : r.status === "Confirmada"
                                  ? "var(--success)"
                                  : undefined,
                          }}
                        />
                      </div>
                    </td>
                    <td>
                      <div className="flex items-center gap-2">
                        <Avatar name={r.operator} />
                        <span>{r.operator}</span>
                      </div>
                    </td>
                    <td>
                      <Badge tone={receiptTone[r.status]}>{r.status}</Badge>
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
            label="recepciones en la vista actual"
          />
        </section>

        {selected ? (
          <aside
            className="panel detail-pane"
            aria-label="Detalle de recepción"
          >
            <div className="panel-heading">
              <div>
                <h2>{selected.code}</h2>
                <small className="font-mono subtle">
                  Albarán / ASN {selected.asn}
                </small>
              </div>
              <Badge tone={receiptTone[selected.status]}>
                {selected.status}
              </Badge>
            </div>
            <div className="detail-body">
              <p className="font-semibold">{selected.supplier}</p>
              <p className="detail-label mt-1">
                Transporte: {selected.carrier} · {selected.eta}
              </p>

              <section>
                <h3>Asignación de muelle</h3>
                <div className="flex justify-between items-center mt-2">
                  <span>
                    <WarehouseBadge code={selected.warehouse} colorIndex={warehouses.find((warehouse) => warehouse.code === selected.warehouse)?.n} /> Muelle{" "}
                    <strong className="font-mono">{selected.dock}</strong>
                  </span>
                  <span className="text-xs muted">
                    {selected.unitsReceived} / {selected.unitsExpected} uds
                  </span>
                </div>
              </section>

              <section>
                <h3>Líneas del albarán</h3>
                <div className="space-y-3 mt-3">
                  {selected.lines.map((line) => (
                    <div
                      key={line.sku}
                      className="py-2 border-b border-line text-sm"
                    >
                      <div className="flex justify-between">
                        <strong>{line.name}</strong>
                        <span className="font-mono">
                          {line.received}/{line.expected}
                        </span>
                      </div>
                      <small className="font-mono muted block mt-1">
                        {line.sku} → Ubicación {line.destLoc}
                      </small>
                    </div>
                  ))}
                </div>
              </section>

              {selected.notes && <p className="alert">{selected.notes}</p>}

              <div className="flex flex-wrap gap-2 mt-4">
                <Button
                  variant="primary"
                  disabled={selected.status === "Confirmada" || busy}
                  onClick={() => setConfirmingCode(selected.code)}
                >
                  Confirmar entrada
                </Button>
                <Button
                  disabled={busy || selected.status === "Incidencia" || selected.status === "Confirmada"}
                  onClick={() => setIncidentReason("")}
                >
                  Registrar incidencia
                </Button>
              </div>
            </div>
          </aside>
        ) : (
          <aside className="panel detail-pane"><Empty title="Ninguna recepción seleccionada" detail="Selecciona una fila para consultar su detalle." /></aside>
        )}
      </div>

      {creating && (
        <OperationForm
          key={scope}
          kind="receipt"
          scope={scope}
          onClose={() => setCreating(false)}
        />
      )}
      {confirmingReceipt && (
        <OperationConfirmation
          title="Confirmar entrada"
          details={[
            { label: "Recepción", value: confirmingReceipt.code },
            { label: "Almacén", value: confirmingReceipt.warehouse },
            { label: "Muelle", value: confirmingReceipt.dock },
          ]}
          // Se recibe lo esperado: la API aún no tiene cantidades recibidas hasta confirmar.
          lines={confirmingReceipt.lines.map((l) => ({ sku: l.sku, qty: l.received || l.expected }))}
          canConfirm={confirmingReceipt.status !== "Confirmada"}
          onClose={() => setConfirmingCode(null)}
          onConfirm={() => warehouseConsumer.confirmReceipt(confirmingReceipt.id)}
        />
      )}
      {incidentReason !== null && selected && (
        <Modal title="Registrar incidencia" onClose={() => { if (!busy) setIncidentReason(null); }}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              setBusy(true);
              try {
                await runConsumerAction(
                  () => warehouseConsumer.reportReceiptIncident(selected.id, incidentReason),
                  setNotice,
                );
                setIncidentReason(null);
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="form-field">
              Motivo de la incidencia
              <textarea required maxLength={1000} value={incidentReason} onChange={(e) => setIncidentReason(e.target.value)} />
            </label>
            <Button type="submit" variant="primary" disabled={busy || !incidentReason.trim()}>
              Registrar incidencia
            </Button>
          </form>
        </Modal>
      )}
      <ActionModal notice={notice} onClose={() => setNotice("")} />
    </>
  );
}
