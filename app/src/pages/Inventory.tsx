import { useMemo, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { ImageUpload } from "../components/ImageUpload";
import {
  Badge,
  Button,
  Empty,
  ExportButton,
  Icon,
  Modal,
  PageHeader,
  Pagination,
  SearchInput,
  WarehouseBadge,
  useDebouncedValue,
} from "../ui";
import {
  useWarehouse,
  normalizeSearch,
  stockStatus,
  warehouseConsumer,
  paginateRows,
  resolveWarehouse,
} from "../consumers/warehouse";

export function Inventory() {
  const { states, items, warehouses, loading, error: stateError } = useWarehouse();
  const [params, setParams] = useSearchParams();
  const requestedFilter = params.get("filter");
  const requestedAction = params.get("action");
  const [q, setQ] = useState(""),
    [localFilter, setLocalFilter] = useState("all"),
    [category, setCategory] = useState("all"),
    [page, setPage] = useState(1);
  const filter =
    requestedFilter === "low" ||
    requestedFilter === "out" ||
    requestedFilter === "blocked" ||
    requestedFilter === "all"
      ? requestedFilter
      : localFilter;
  const setFilter = (next: string) => {
    setLocalFilter(next);
    if (params.has("filter")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("filter");
      setParams(nextParams, { replace: true });
    }
  };
  const debouncedQ = useDebouncedValue(q, 150);
  const [localAction, setLocalAction] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const action = localAction || (requestedAction === "create" ? "Nuevo artículo" : "");
  const setAction = (next: string) => {
    setLocalAction(next);
    if (!next && params.has("action")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("action");
      setParams(nextParams, { replace: true });
    }
  };

  const requestedWarehouse = params.get("warehouse");
  const warehouse = warehouses.some((w) => w.code === requestedWarehouse)
    ? requestedWarehouse!
    : "all";

  const scoped = useMemo(
    () =>
      items
        .filter((i) => warehouse === "all" || i.warehouse === warehouse)
        .map((i) => ({ ...i, st: stockStatus(i) })),
    [items, warehouse],
  );

  const countsByStatus = useMemo(() => {
    const counts = { all: scoped.length, low: 0, out: 0, blocked: 0, ok: 0 };
    for (const i of scoped) {
      counts[i.st] = (counts[i.st] || 0) + 1;
    }
    return counts;
  }, [scoped]);

  const categories = useMemo(
    () => [...new Set(scoped.map((i) => i.cat))],
    [scoped],
  );

  // La categoría elegida puede no existir en el almacén actual.
  const cat = categories.includes(category) ? category : "all";

  const rows = useMemo(() => {
    const needle = normalizeSearch(debouncedQ);
    const order = ["blocked", "out", "low", "ok"];
    return scoped
      .filter(
        (i) =>
          (filter === "all" || i.st === filter) &&
          (cat === "all" || i.cat === cat) &&
          (!needle || normalizeSearch(`${i.name} ${i.sku}`).includes(needle)),
      )
      .sort((a, b) => order.indexOf(a.st) - order.indexOf(b.st));
  }, [scoped, filter, cat, debouncedQ]);

  const paginated = useMemo(() => paginateRows(rows, page, 50), [rows, page]);

  const itemParam = params.get("item");
  const selected = useMemo(
    () =>
      itemParam
        ? rows.find(
            (i) =>
              `${i.warehouse}:${i.sku}` === itemParam || i.sku === itemParam,
          ) || null
        : null,
    [rows, itemParam],
  );

  const selectRow = (i: (typeof rows)[number]) => {
    const p = new URLSearchParams(params);
    const key = `${i.warehouse}:${i.sku}`;
    if (p.get("item") === key) p.delete("item");
    else p.set("item", key);
    setParams(p);
  };

  const open = (name: string) => {
    setError("");
    setAction(name);
  };

  return (
    <>
      <PageHeader
        title="Inventario"
        subtitle={warehouse === "all" ? "Todos los almacenes" : warehouse}
      >
        <ExportButton
          filename="inventario.csv"
          title="Existencias de inventario"
          filters={`Almacén: ${warehouse === "all" ? "Todos" : warehouse} · Estado: ${filter === "all" ? "Todos" : states[filter as keyof typeof states].label} · Categoría: ${cat === "all" ? "Todas" : cat}${debouncedQ ? ` · Búsqueda: "${debouncedQ}"` : ""}`}
          rows={() => [
            ["SKU", "Artículo", "Almacén", "Disponible"],
            ...rows.map((i) => [i.sku, i.name, i.warehouse, String(i.disp)]),
          ]}
        />
        <Button onClick={() => open("Importar artículos")}>Importar</Button>
        <Button variant="primary" onClick={() => open("Nuevo artículo")}>
          Nuevo artículo
        </Button>
      </PageHeader>
      {stateError && (
        <p role="alert" className="alert mb-4">
          {stateError}
        </p>
      )}
      <div className="detail-layout">
        <section className="panel">
          <div className="tabs">
            {(["all", "low", "out", "blocked"] as const).map((key) => (
              <button
                key={key}
                type="button"
                className={filter === key ? "active" : ""}
                aria-pressed={filter === key}
                onClick={() => {
                  setFilter(key);
                  setPage(1);
                }}
              >
                {key === "all" ? "Todos" : states[key].label}{" "}
                <span>{countsByStatus[key]}</span>
              </button>
            ))}
          </div>
          <div className="toolbar">
            <SearchInput
              value={q}
              onChange={(val) => {
                setQ(val);
                setPage(1);
              }}
              placeholder="Buscar artículo o SKU"
            />
            <select
              aria-label="Categoría"
              value={cat}
              onChange={(e) => {
                setCategory(e.target.value);
                setPage(1);
              }}
            >
              <option value="all">Todas las categorías</option>
              {categories.map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          {loading ? (
            <p className="p-6 muted" role="status">
              Cargando inventario…
            </p>
          ) : (
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Artículo</th>
                    <th>Almacén / ubicación</th>
                    <th>Disponible</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {paginated.data.map((i) => (
                    <tr
                      key={`${i.warehouse}:${i.sku}`}
                      className={`cursor-pointer ${selected?.sku === i.sku && selected?.warehouse === i.warehouse ? "selected-row" : ""}`}
                      onClick={() => selectRow(i)}
                    >
                      <td>
                        <button
                          type="button"
                          className="text-left"
                          aria-pressed={selected?.sku === i.sku && selected?.warehouse === i.warehouse}
                          onClick={(e) => {
                            e.stopPropagation();
                            selectRow(i);
                          }}
                        >
                          <strong>{i.name}</strong>
                          <small className="font-mono">
                            {i.sku} · {i.cat}
                          </small>
                        </button>
                      </td>
                      <td className="font-mono">
                        {i.warehouse}
                        <small>
                          {i.loc}
                          {i.more > 0 && ` (+${i.more} ubicaciones)`}
                        </small>
                      </td>
                      <td>
                        <strong>{i.disp.toLocaleString("es-ES")}</strong>
                        <small>mín. {i.min}</small>
                      </td>
                      <td>
                        <Badge tone={states[i.st].tone}>
                          {states[i.st].label}
                        </Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {rows.length === 0 && <Empty />}
          <Pagination
            page={paginated.page}
            pageSize={paginated.pageSize}
            total={paginated.total}
            onPageChange={setPage}
            label="artículos · Ordenados por estado"
          />
        </section>
        {selected ? (
          <aside className="panel detail-pane" aria-label="Detalle de artículo">
            <div className="panel-heading">
              <div>
                <h2>{selected.name}</h2>
                <small className="font-mono subtle">{selected.sku}</small>
              </div>
              <button
                type="button"
                className="icon-button"
                aria-label="Cerrar detalle"
                onClick={() => {
                  const p = new URLSearchParams(params);
                  p.delete("item");
                  setParams(p);
                }}
              >
                <Icon name="close" size={14} />
              </button>
            </div>
            <div className="detail-body">
              {selected.imageUrl && <img src={selected.imageUrl} alt={selected.name} className="max-h-40 mb-3" />}
              <ImageUpload label="Foto del producto" onUpload={(file) => warehouseConsumer.uploadProductImage(selected.id, file)} />
              <Badge tone={states[selected.st].tone}>
                {states[selected.st].label}
              </Badge>
              <p className="detail-label mt-3">
                {selected.sku} · EAN {selected.ean || "—"}
              </p>
              <section>
                <h3>Stock en {selected.warehouse}</h3>
                <div className="grid grid-cols-3 gap-3 mt-4">
                  {[
                    ["Disponible", selected.disp.toLocaleString("es-ES")],
                    ["Reservado", selected.res.toLocaleString("es-ES")],
                    [
                      "Total",
                      (selected.disp + selected.res).toLocaleString("es-ES"),
                    ],
                  ].map(([label, value]) => (
                    <div key={label}>
                      <small className="muted">{label}</small>
                      <p className="text-2xl font-bold mt-1">{value}</p>
                    </div>
                  ))}
                </div>
              </section>
              {selected.disp < selected.min && (
                <p className="alert">
                  Faltan {selected.min - selected.disp} unidades para cubrir el
                  mínimo. Consulta el stock de otros almacenes.
                </p>
              )}
              <section>
                <h3>En otros almacenes de la organización</h3>
                {items
                  .filter(
                    (i) =>
                      i.sku === selected.sku &&
                      i.warehouse !== selected.warehouse,
                  )
                  .map((i) => (
                    <div
                      key={i.warehouse}
                      className="flex justify-between py-3 border-b border-line text-sm"
                    >
                      <WarehouseBadge code={i.warehouse} colorIndex={warehouses.find((warehouse) => warehouse.code === i.warehouse)?.n} />
                      <span>{i.disp.toLocaleString("es-ES")} uds</span>
                    </div>
                  ))}
              </section>
              <section>
                <h3>Ubicaciones en {selected.warehouse}</h3>
                <p className="my-3 font-mono">{selected.loc}</p>
                <Link
                  className="text-link"
                  to={`/map?warehouse=${selected.warehouse}&location=${selected.loc}`}
                >
                  Ver en el mapa <Icon name="arrow" size={14} />
                </Link>
              </section>
              <div className="flex flex-wrap gap-2 mt-4">
                <Button onClick={() => open("Ajustar stock")}>
                  Ajustar stock
                </Button>
                <Link className="btn btn-primary" to={`/transfers/new?warehouse=${selected.warehouse}`}>
                  Crear traspaso
                </Link>
              </div>
            </div>
          </aside>
        ) : (
          <aside className="panel detail-pane" aria-label="Detalle de artículo">
            <Empty
              title="Ningún artículo seleccionado"
              detail="Selecciona cualquier fila de la tabla para consultar su ficha de existencias, reparto por almacén y acciones."
            />
          </aside>
        )}
      </div>
      {action && (
        <Modal title={action} onClose={() => setAction("")}>
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              if (busy) return;
              setBusy(true);
              setError("");
              const data = new FormData(e.currentTarget);
              try {
                if (action === "Ajustar stock" && selected) {
                  await warehouseConsumer.adjustItemStock({
                    warehouse: selected.warehouse,
                    sku: selected.sku,
                    itemName: selected.name,
                    qty: Number(data.get("qty")),
                    location: selected.loc,
                    note: String(data.get("note")),
                  });
                } else {
                  let entries;
                  if (action === "Importar artículos") {
                    try {
                      entries = JSON.parse(String(data.get("json")));
                    } catch {
                      throw Error("El JSON no es válido.");
                    }
                  } else {
                    entries = [
                          {
                            sku: String(data.get("sku") || ""),
                            name: String(data.get("name") || ""),
                            cat: String(data.get("cat") || ""),
                            loc: String(data.get("loc") || ""),
                            warehouse: String(data.get("warehouse") || ""),
                            disp: Number(data.get("disp")),
                            min: Number(data.get("min")),
                            unitCost:
                              data.get("unitCost") === ""
                                ? undefined
                                : Number(data.get("unitCost")),
                          },
                        ];
                  }
                  await warehouseConsumer.createOrImportItems(entries);
                }
                setAction("");
              } catch (err) {
                setError(
                  err instanceof Error ? err.message : "No se pudo guardar.",
                );
              } finally {
                setBusy(false);
              }
            }}
          >
            {action === "Importar artículos" ? (
              <label className="form-field">
                Artículos en JSON (sku, name, cat, loc, warehouse, disp, min)
                <textarea
                  name="json"
                  required
                  placeholder="Pega la lista de artículos en formato JSON"
                />
              </label>
            ) : action === "Ajustar stock" ? (
              <>
                <label className="form-field">
                  Variación de unidades (positiva o negativa)
                  <input name="qty" type="number" required step="1" />
                </label>
                <label className="form-field">
                  Motivo
                  <textarea name="note" required />
                </label>
              </>
            ) : (
              <>
                {[
                  ["sku", "SKU"],
                  ["name", "Nombre"],
                  ["cat", "Categoría"],
                  ["loc", "Ubicación"],
                ].map(([name, label]) => (
                  <label className="form-field" key={name}>
                    {label}
                    <input name={name} required />
                  </label>
                ))}
                <label className="form-field">
                  Almacén
                  <select
                    name="warehouse"
                    defaultValue={resolveWarehouse(warehouses, warehouse)}
                  >
                    {warehouses.filter((w) => w.active !== false).map((w) => (
                      <option key={w.code}>{w.code}</option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  Coste unitario (€)
                  <input name="unitCost" type="number" min="0" step="0.01" />
                </label>
                {[
                  ["disp", "Disponible"],
                  ["min", "Mínimo"],
                ].map(([name, label]) => (
                  <label className="form-field" key={name}>
                    {label}
                    <input
                      name={name}
                      type="number"
                      min="0"
                      step="1"
                      defaultValue="0"
                      required
                    />
                  </label>
                ))}
              </>
            )}
            {error && (
              <p role="alert" className="danger">
                {error}
              </p>
            )}
            <Button type="submit" variant="primary" disabled={busy}>
              {busy ? "Guardando…" : "Guardar"}
            </Button>
          </form>
        </Modal>
      )}
    </>
  );
}
