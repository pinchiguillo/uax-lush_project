import { useMemo, useState } from "react";
import { Link, useSearchParams, useNavigate } from "react-router-dom";
import {
  Avatar,
  Badge,
  Button,
  Empty,
  ExportButton,
  Icon,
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
  normalizeSearch,
  paginateRows,
  resolveWarehouse,
} from "../consumers/warehouse";
import { ActionModal, StatusTabs } from "../components";
import type { MovementType } from "../types";

export function Movements() {
  const { movementTone, movements, warehouses, items, movementTypes } = useWarehouse();
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";

  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 150);
  const rawTab = params.get("tab");
  // Una pestaña desconocida en la URL se ignora para no dejar el listado vacío.
  const requestedTab = (movementTypes as string[]).includes(rawTab ?? "")
    ? (rawTab as MovementType)
    : null;
  const requestedAction = params.get("action");
  const [localTypeFilter, setLocalTypeFilter] = useState<"all" | MovementType>(
    "all",
  );
  const typeFilter: "all" | MovementType = requestedTab || localTypeFilter;
  const setTypeFilter = (next: "all" | MovementType) => {
    setLocalTypeFilter(next);
    if (params.has("tab")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("tab");
      setParams(nextParams, { replace: true });
    }
  };
  const [page, setPage] = useState(1);
  const selectedId = params.get("movement");
  const setSelectedId = (id: string | null) => {
    const next = new URLSearchParams(params);
    if (id) next.set("movement", id); else next.delete("movement");
    setParams(next);
  };
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);
  const [formError, setFormError] = useState("");
  const [whSel, setWhSel] = useState(() => resolveWarehouse(warehouses, scope));
  const [movementType, setMovementType] = useState<string>(movementTypes[0] ?? "");
  const [localAdjustModal, setLocalAdjustModal] = useState(false);
  const adjustModal = localAdjustModal || requestedAction === "adjust";
  const setAdjustModal = (next: boolean) => {
    setLocalAdjustModal(next);
    // Al reabrir, el formulario empieza de cero (antes lo hacía el defaultValue del select).
    if (!next) { setFormError(""); setMovementType(movementTypes[0] ?? ""); }
    if (!next && params.has("action")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("action");
      setParams(nextParams, { replace: true });
    }
  };

  const scopedMovements = useMemo(
    () => movements.filter((m) => scope === "all" || m.warehouse === scope),
    [movements, scope],
  );

  const countsByType = useMemo(() => {
    const counts: Record<string, number> = {
      all: scopedMovements.length,
      Recepción: 0,
      Expedición: 0,
      Traspaso: 0,
      Reubicación: 0,
      Ajuste: 0,
      totalUnits: 0,
    };
    for (const m of scopedMovements) {
      counts[m.type] = (counts[m.type] || 0) + 1;
      counts.totalUnits += Math.abs(m.qty);
    }
    return counts;
  }, [scopedMovements]);

  const rows = useMemo(() => {
    const needle = normalizeSearch(debouncedQ);
    return scopedMovements.filter(
      (m) =>
        (typeFilter === "all" || m.type === typeFilter) &&
        (!needle ||
          normalizeSearch(
            `${m.id} ${m.sku} ${m.itemName} ${m.operator} ${m.reference} ${m.origin} ${m.destination} ${m.note || ""}`,
          ).includes(needle)),
    );
  }, [scopedMovements, typeFilter, debouncedQ]);

  const paginated = useMemo(() => paginateRows(rows, page, 50), [rows, page]);

  const selected = useMemo(
    () => (selectedId ? rows.find((r) => r.id === selectedId) || null : null),
    [rows, selectedId],
  );

  return (
    <>
      <PageHeader
        title="Movimientos"
        subtitle={
          scope === "all"
            ? `Registro trazable de entradas, salidas, reubicaciones y ajustes en todos los almacenes`
            : `Historial operativo del almacén ${scope}`
        }
      >
        <ExportButton
          filename="movimientos.csv"
          title="Historial de movimientos de inventario"
          filters={`Almacén: ${scope === "all" ? "Todos" : scope} · Tipo: ${typeFilter === "all" ? "Todos" : typeFilter}${debouncedQ ? ` · Búsqueda: "${debouncedQ}"` : ""}`}
          rows={() => [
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
          ]}
        />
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
          label="Movimientos registrados"
          value={String(countsByType.all)}
          note="En el registro seleccionado"
        />
        <Kpi
          label="Unidades movidas"
          value={String(countsByType.totalUnits)}
          note="En el registro seleccionado"
        />
        <Kpi
          label="Reubicaciones internas"
          value={String(countsByType.Reubicación)}
          note="En el registro seleccionado"
        />
        <Kpi
          label="Ajustes de inventario"
          value={String(countsByType.Ajuste)}
          note="En el registro seleccionado"
          warning
        />
      </div>

      <div className="detail-layout movements-layout">
        <section className="panel">
          <StatusTabs
            active={typeFilter}
            onChange={(next) => {
              setTypeFilter(next);
              setPage(1);
            }}
            tabs={[
              { key: "all", label: "Todos", count: countsByType.all },
              {
                key: "Recepción",
                label: "Recepciones",
                count: countsByType.Recepción,
              },
              {
                key: "Expedición",
                label: "Expediciones",
                count: countsByType.Expedición,
              },
              {
                key: "Traspaso",
                label: "Traspasos",
                count: countsByType.Traspaso,
              },
              {
                key: "Reubicación",
                label: "Reubicaciones",
                count: countsByType.Reubicación,
              },
              {
                key: "Ajuste",
                label: "Ajustes",
                count: countsByType.Ajuste,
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
              placeholder="Buscar por código, SKU, operario o documento"
            />
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th scope="col">Hora / Código</th>
                  <th scope="col">Tipo</th>
                  <th scope="col">Artículo</th>
                  <th scope="col">Recorrido</th>
                  <th scope="col">Cantidad</th>
                  <th scope="col">Operario</th>
                </tr>
              </thead>
              <tbody>
                {paginated.data.map((m) => (
                  <tr
                    key={m.id}
                    className={`cursor-pointer ${selected?.id === m.id ? "selected-row" : ""}`}
                    onClick={() =>
                      setSelectedId(selectedId === m.id ? null : m.id)
                    }
                  >
                    <td>
                      <button
                        type="button"
                        className="text-left"
                        aria-pressed={selected?.id === m.id}
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedId(selectedId === m.id ? null : m.id);
                        }}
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
                      <WarehouseBadge code={m.warehouse} colorIndex={warehouses.find((warehouse) => warehouse.code === m.warehouse)?.n} />{" "}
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
                        {m.qty > 0 && m.type !== "Reubicación"
                          ? `+${m.qty}`
                          : m.qty}{" "}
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
          <Pagination
            page={paginated.page}
            pageSize={paginated.pageSize}
            total={paginated.total}
            onPageChange={setPage}
            label="movimientos"
            rightNote="Trazabilidad por lote y ubicación"
          />
        </section>

        {selected ? (
          <aside
            className="panel detail-pane"
            aria-label="Detalle del movimiento"
          >
            <div className="panel-heading">
              <div>
                <h2>{selected.id}</h2>
                <small className="font-mono subtle">
                  {selected.date} · {selected.time}
                </small>
              </div>
              <div className="flex items-center gap-2">
                <Badge tone={movementTone[selected.type]}>
                  {selected.type}
                </Badge>
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Cerrar detalle"
                  onClick={() => setSelectedId(null)}
                >
                  <Icon name="close" size={14} />
                </button>
              </div>
            </div>
            <div className="detail-body">
              <div className="flex items-center justify-between">
                <WarehouseBadge code={selected.warehouse} colorIndex={warehouses.find((warehouse) => warehouse.code === selected.warehouse)?.n} />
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
                    to={`/inventory?warehouse=${encodeURIComponent(selected.warehouse)}&item=${encodeURIComponent(selected.sku)}`}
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
                  to={`/map?warehouse=${encodeURIComponent(selected.warehouse)}${selected.destination && selected.destination !== "Retirada" ? `&location=${encodeURIComponent(selected.destination)}` : ""}`}
                >
                  Ver en mapa
                </Link>
                <Button onClick={() => window.print()}>
                  Imprimir justificante
                </Button>
              </div>
            </div>
          </aside>
        ) : (
          <aside
            className="panel detail-pane"
            aria-label="Detalle del movimiento"
          >
            <Empty
              title="Ningún movimiento seleccionado"
              detail="Pulsa sobre cualquier movimiento de la tabla para ver su documento de origen, ubicaciones y observaciones."
            />
          </aside>
        )}
      </div>

      {adjustModal && (
        <Modal
          title="Registrar movimiento o reubicación"
          onClose={() => setAdjustModal(false)}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              setBusy(true);
              setFormError("");
              const data = new FormData(e.currentTarget);
              try {
                await warehouseConsumer.registerMovement({
                  sku: String(data.get("sku")),
                  warehouse: String(data.get("warehouse")),
                  type: data.get("type") as MovementType,
                  qty: Number(data.get("qty")),
                  origin: String(data.get("origin")),
                  destination: String(data.get("destination")),
                  note: String(data.get("note")),
                });
                setAdjustModal(false);
                setNotice("Movimiento registrado.");
              } catch (error) {
                setFormError(
                  error instanceof Error
                    ? error.message
                    : "No se pudo guardar.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            <label className="form-field">
              Tipo de operación
              <select name="type" value={movementType} onChange={(event) => { setMovementType(event.target.value); if (event.target.value === "Traspaso") navigate(`/transfers/new?warehouse=${resolveWarehouse(warehouses, scope)}`); }}>
                {movementTypes.map((type) => <option key={type}>{type}</option>)}
              </select>
            </label>
            <label className="form-field">
              Almacén
              <select
                name="warehouse"
                value={whSel}
                onChange={(e) => setWhSel(e.target.value)}
              >
                {warehouses.map((w) => (
                  <option key={w.code}>{w.code}</option>
                ))}
              </select>
            </label>
            <label className="form-field">
              SKU del artículo
              <input
                key={whSel}
                name="sku"
                required
                list="movement-skus"
                placeholder="SKU del artículo"
              />
              <datalist id="movement-skus">
                {[...new Set(items.filter((i) => i.warehouse === whSel).map((i) => i.sku))].map((sku) => (
                  <option key={sku}>{sku}</option>
                ))}
              </datalist>
            </label>
            <div className="grid grid-cols-2 gap-3">
              <label className="form-field">
                Ubicación origen
                <input name="origin" required placeholder="Ubicación origen" />
              </label>
              <label className="form-field">
                Ubicación destino
                <input name="destination" required placeholder="Ubicación destino" />
              </label>
            </div>
            <label className="form-field">
              Cantidad (unidades)
              <input
                name="qty"
                required
                type="number"
                step="1"
              />
              <small>Usa una cantidad negativa para salidas o mermas.</small>
            </label>
            <label className="form-field">
              {movementType === "Ajuste" ? "Motivo del ajuste" : "Motivo / Observaciones"}
              <textarea
                name="note"
                required={movementType === "Ajuste"}
                placeholder={movementType === "Ajuste" ? "Obligatorio: explica por qué se ajusta el stock" : "Observaciones opcionales"}
              />
            </label>
            {formError && <p role="alert" className="danger">{formError}</p>}
            <div className="flex justify-end gap-2">
              <Button type="button" onClick={() => setAdjustModal(false)}>
                Cancelar
              </Button>
              <Button variant="primary" type="submit" disabled={busy}>
                {busy ? "Guardando…" : "Registrar movimiento"}
              </Button>
            </div>
          </form>
        </Modal>
      )}

      <ActionModal notice={notice} onClose={() => setNotice("")} />
    </>
  );
}
