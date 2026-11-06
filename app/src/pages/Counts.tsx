import { OperationForm } from "../components/OperationForm";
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
} from "@estiba/ui";
import {
  useWarehouse,
  warehouseConsumer,
  runConsumerAction,
  normalizeSearch,
  paginateRows,
} from "../consumers/warehouse";
import { ActionModal, StatusTabs } from "../components";
import type { CountStatus } from "../types";

export function Counts() {
  const { countTone, cycleCounts, warehouses } = useWarehouse();
  const [params, setParams] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";

  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 150);
  const requestedTab = params.get("tab") as "all" | CountStatus | null;
  const requestedAction = params.get("action");
  const [localTab, setLocalTab] = useState<"all" | CountStatus>("all");
  const tab: "all" | CountStatus = requestedTab || localTab;
  const setTab = (next: "all" | CountStatus) => {
    setLocalTab(next);
    if (params.has("tab")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("tab");
      setParams(nextParams, { replace: true });
    }
  };
  const [page, setPage] = useState(1);
  const selectedCode = params.get("count");
  const setSelectedCode = (code: string) => {
    const next = new URLSearchParams(params);
    if (code === selectedCode) next.delete("count"); else next.set("count", code);
    setParams(next);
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
  const [counting, setCounting] = useState(false);
  const [busy, setBusy] = useState(false);

  const scopedCounts = useMemo(
    () => cycleCounts.filter((c) => scope === "all" || c.warehouse === scope),
    [cycleCounts, scope],
  );
  const rows = useMemo(() => {
    const needle = normalizeSearch(debouncedQ);
    return scopedCounts.filter(
      (c) =>
        (tab === "all" || c.status === tab) &&
        (!needle ||
          normalizeSearch(`${c.code} ${c.zone} ${c.scope} ${c.operator}`).includes(
            needle,
          )),
    );
  }, [scopedCounts, tab, debouncedQ]);

  const paginated = useMemo(() => paginateRows(rows, page, 50), [rows, page]);
  const selected = rows.find((c) => c.code === selectedCode) ?? null;

  return (
    <>
      <PageHeader
        title="Recuentos"
        subtitle={
          scope === "all"
            ? "Recuentos cíclicos y auditorías de ubicación"
            : `Auditorías e inventario físico en ${scope}`
        }
      >
        <ExportButton
          filename="recuentos.csv"
          title="Recuentos cíclicos y auditorías de stock"
          filters={`Almacén: ${scope === "all" ? "Todos" : scope} · Estado: ${tab}${debouncedQ ? ` · Búsqueda: "${debouncedQ}"` : ""}`}
          rows={() => [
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
          ]}
        />
        <Button icon="plus" variant="primary" onClick={() => setCreating(true)}>
          Nuevo recuento
        </Button>
      </PageHeader>

      <div className="kpi-grid">
        <Kpi
          label="Recuentos activos"
          value={String(
            scopedCounts.filter((c) => c.status !== "Aprobado").length,
          )}
          note="En los almacenes seleccionados"
        />
        <Kpi
          label="Pendientes de aprobar"
          value={String(
            scopedCounts.filter((c) => c.status === "Pendiente de aprobar")
              .length,
          )}
          note="En los almacenes seleccionados"
          warning
        />
        <Kpi
          label="Ubicaciones verificadas"
          value={`${scopedCounts.reduce((n, c) => n + c.locationsCounted, 0)} / ${scopedCounts.reduce((n, c) => n + c.locationsTotal, 0)}`}
          note="En los almacenes seleccionados"
        />
        <Kpi
          label="Diferencia neta de unidades"
          value={String(scopedCounts.reduce((n, c) => n + c.netDiff, 0))}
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
              onChange={(val) => {
                setQ(val);
                setPage(1);
              }}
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
                {paginated.data.map((c) => (
                  <tr
                    key={c.code}
                    className={`cursor-pointer ${selected?.code === c.code ? "selected-row" : ""}`}
                    onClick={() => setSelectedCode(c.code)}
                  >
                    <td>
                      <button
                        type="button"
                        className="text-left"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedCode(c.code);
                        }}
                      >
                        <strong className="font-mono">{c.code}</strong>
                        <small>{c.startedAt}</small>
                      </button>
                    </td>
                    <td>
                      <WarehouseBadge code={c.warehouse} colorIndex={warehouses.find((warehouse) => warehouse.code === c.warehouse)?.n} />{" "}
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
          <Pagination
            page={paginated.page}
            pageSize={paginated.pageSize}
            total={paginated.total}
            onPageChange={setPage}
            label="recuentos · La aprobación aplica el ajuste de stock"
          />
        </section>

        {selected ? (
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
                {["En curso", "Programado"].includes(selected.status) && (
                  <Button onClick={() => setCounting(true)}>
                    Registrar conteo
                  </Button>
                )}
                <Button
                  variant="primary"
                  disabled={selected.status !== "Pendiente de aprobar" || busy}
                  onClick={async () => {
                    if (busy) return;
                    setBusy(true);
                    try {
                      await runConsumerAction(
                        () => warehouseConsumer.approveCycleCount(selected.code),
                        setNotice,
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Aprobar y ajustar stock
                </Button>
                <Button
                  disabled={busy}
                  onClick={async () => {
                    if (busy) return;
                    setBusy(true);
                    try {
                      await runConsumerAction(
                        () => warehouseConsumer.requestRecount(selected.code),
                        setNotice,
                      );
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Pedir segundo conteo
                </Button>
              </div>
            </div>
          </aside>
        ) : (
          <aside className="panel detail-pane"><Empty title="Ningún recuento seleccionado" detail="Selecciona una fila para consultar su detalle." /></aside>
        )}
      </div>

      {creating && (
        <OperationForm
          key={scope}
          kind="count"
          scope={scope}
          onClose={() => setCreating(false)}
        />
      )}
      {counting && selected && (
        <Modal title="Registrar conteo" onClose={() => setCounting(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const quantities: Record<string, number> = {};
              for (const line of selected.discrepancies) {
                quantities[line.sku] = Number(form.get(line.sku));
              }
              void runConsumerAction(
                () =>
                  warehouseConsumer.submitCycleCount(selected.code, quantities),
                setNotice,
              ).then((saved) => {
                if (saved) setCounting(false);
              });
            }}
          >
            {selected.discrepancies.map((line) => (
              <label className="form-field" key={line.sku}>
                {line.name}
                <input
                  name={line.sku}
                  type="number"
                  min="0"
                  step="1"
                  required
                />
              </label>
            ))}
            <Button type="submit">Guardar conteo</Button>
          </form>
        </Modal>
      )}
      <ActionModal notice={notice} onClose={() => setNotice("")} />
    </>
  );
}
