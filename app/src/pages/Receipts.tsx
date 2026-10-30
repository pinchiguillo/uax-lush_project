import { OperationForm } from "../components/OperationForm";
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
import {
  useWarehouse,
  runAction,
  recordMovement,
  normalizeSearch,
} from "../consumers/warehouse";
import { ActionModal, StatusTabs } from "../components";
import type { BadgeTone, ReceiptStatus } from "../types";

const receiptTone: Record<ReceiptStatus, BadgeTone> = {
  Confirmada: "success",
  "En descarga": "primary",
  "Control de calidad": "warning",
  Programada: "neutral",
  Incidencia: "danger",
};

export function Receipts() {
  const { receipts, warehouses } = useWarehouse();
  const [params] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";

  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"all" | ReceiptStatus>("all");
  const [selectedCode, setSelectedCode] = useState(receipts[0]?.code || "");
  const [notice, setNotice] = useState("");
  const [creating, setCreating] = useState(false);
  const [busy, setBusy] = useState(false);

  const scopedReceipts = receipts.filter(
    (r) => scope === "all" || r.warehouse === scope,
  );
  const rows = scopedReceipts.filter(
    (r) =>
      (tab === "all" || r.status === tab) &&
      normalizeSearch(
        `${r.code} ${r.supplier} ${r.asn} ${r.dock} ${r.operator}`,
      ).includes(normalizeSearch(q)),
  );
  const selected = rows.find((r) => r.code === selectedCode) || rows[0];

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
        <Button
          icon="download"
          onClick={() =>
            downloadCsv("recepciones.csv", [
              [
                "Recepción",
                "Proveedor",
                "Almacén",
                "Muelle",
                "Estado",
                "Palés recibidos",
                "Unidades recibidas",
              ],
              ...rows.map((r) => [
                r.code,
                r.supplier,
                r.warehouse,
                r.dock,
                r.status,
                `${r.palletsReceived}/${r.palletsExpected}`,
                `${r.unitsReceived}/${r.unitsExpected}`,
              ]),
            ])
          }
        >
          Exportar
        </Button>
        <Button icon="plus" variant="primary" onClick={() => setCreating(true)}>
          Nueva recepción
        </Button>
      </PageHeader>

      <div className="kpi-grid">
        <Kpi
          label="Recepciones registradas"
          value={String(scopedReceipts.length)}
          note="En los almacenes seleccionados"
        />
        <Kpi
          label="En descarga y control"
          value={String(
            scopedReceipts.filter((r) =>
              ["En descarga", "Control de calidad"].includes(r.status),
            ).length,
          )}
          note="En los almacenes seleccionados"
        />
        <Kpi
          label="Palés recibidos"
          value={`${scopedReceipts.reduce((n, r) => n + r.palletsReceived, 0)} / ${scopedReceipts.reduce((n, r) => n + r.palletsExpected, 0)}`}
          note="En los almacenes seleccionados"
        />
        <Kpi
          label="Con incidencia"
          value={String(
            scopedReceipts.filter((r) => r.status === "Incidencia").length,
          )}
          note="En los almacenes seleccionados"
          warning
        />
      </div>

      <div className="detail-layout">
        <section className="panel">
          <StatusTabs
            active={tab}
            onChange={setTab}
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
              onChange={setQ}
              placeholder="Buscar recepción, proveedor, albarán o muelle"
            />
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Recepción</th>
                  <th>Proveedor</th>
                  <th>Almacén / Muelle</th>
                  <th>Progreso (palés)</th>
                  <th>Responsable</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr
                    key={r.code}
                    className={selected?.code === r.code ? "selected-row" : ""}
                  >
                    <td>
                      <button
                        type="button"
                        className="text-left"
                        onClick={() => setSelectedCode(r.code)}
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
                      <WarehouseBadge code={r.warehouse} />{" "}
                      <span className="font-mono">{r.dock}</span>
                    </td>
                    <td>
                      {r.palletsReceived} / {r.palletsExpected} palés
                      <div className="capacity">
                        <span
                          style={{
                            width: `${(100 * r.palletsReceived) / r.palletsExpected}%`,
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
          <div className="table-footer">
            <span>{rows.length} recepciones en la vista actual</span>
          </div>
        </section>

        {selected && (
          <aside
            className="panel detail-pane"
            aria-label="Detalle de recepción"
          >
            <div className="panel-heading">
              <div>
                <h2>{selected.code}</h2>
                <small className="font-mono subtle">
                  Albarán {selected.asn}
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
                    <WarehouseBadge code={selected.warehouse} /> Muelle{" "}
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
                  onClick={async () => {
                    if (busy) return;
                    setBusy(true);
                    try {
                      await runAction((d) => {
                        const r = d.receipts.find(
                          (r) => r.code === selected.code,
                        )!;
                        if (r.status === "Confirmada")
                          throw Error("La recepción ya está confirmada.");
                        for (const line of r.lines) {
                          if (line.received)
                            recordMovement(d, {
                              sku: line.sku,
                              itemName: line.name,
                              warehouse: r.warehouse,
                              type: "Recepción",
                              qty: line.received,
                              origin: r.dock,
                              destination: line.destLoc,
                            });
                        }
                        r.status = "Confirmada";
                      }, setNotice);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Confirmar entrada
                </Button>
                <Button
                  disabled={busy}
                  onClick={async () => {
                    if (busy) return;
                    setBusy(true);
                    try {
                      await runAction((d) => {
                        const r = d.receipts.find(
                          (r) => r.code === selected.code,
                        )!;
                        if (r.status === "Confirmada")
                          throw Error("La recepción ya está cerrada.");
                        r.status = "Incidencia";
                        r.notes = "Incidencia registrada: pendiente de revisión.";
                      }, setNotice);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Registrar incidencia
                </Button>
              </div>
            </div>
          </aside>
        )}
      </div>

      {creating && (
        <OperationForm
          kind="receipt"
          scope={scope}
          onClose={() => setCreating(false)}
        />
      )}
      <ActionModal notice={notice} onClose={() => setNotice("")} />
    </>
  );
}
