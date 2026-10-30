import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Badge,
  Button,
  Empty,
  Icon,
  Modal,
  PageHeader,
  SearchInput,
  WarehouseBadge,
  downloadCsv,
} from "@estiba/ui";
import {
  useWarehouse,
  normalizeSearch,
  stockStatus,
  warehouseConsumer,
  recordMovement,
} from "../consumers/warehouse";
import type { InventoryItem } from "../types";
const states: Record<
  string,
  { label: string; tone: "danger" | "warning" | "success" | "neutral" }
> = {
  out: { label: "Sin stock", tone: "danger" },
  low: { label: "Bajo mínimo", tone: "warning" },
  ok: { label: "En stock", tone: "success" },
  blocked: { label: "Bloqueado", tone: "neutral" },
};
const labels = {
  out: "Sin stock",
  low: "Bajo mínimo",
  ok: "En stock",
  blocked: "Bloqueado",
};
export function Inventory() {
  const { items, warehouses } = useWarehouse();
  const [params, setParams] = useSearchParams();
  const [q, setQ] = useState(""),
    [filter, setFilter] = useState("all"),
    [category, setCategory] = useState("all");
  const [action, setAction] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const warehouse = params.get("warehouse") || "all";
  const scoped = items
    .filter((i) => warehouse === "all" || i.warehouse === warehouse)
    .map((i) => ({ ...i, st: stockStatus(i) }));
  const rows = scoped.filter(
    (i) =>
      (filter === "all" || i.st === filter) &&
      (category === "all" || i.cat === category) &&
      normalizeSearch(`${i.name} ${i.sku}`).includes(normalizeSearch(q)),
  );
  const selected =
    rows.find(
      (i) =>
        `${i.warehouse}:${i.sku}` === params.get("item") ||
        i.sku === params.get("item"),
    ) || rows[0];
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
        <Button
          onClick={() =>
            downloadCsv("inventario.csv", [
              ["SKU", "Artículo", "Almacén", "Disponible"],
              ...rows.map((i) => [i.sku, i.name, i.warehouse, String(i.disp)]),
            ])
          }
        >
          Exportar
        </Button>
        <Button onClick={() => open("Importar artículos")}>Importar</Button>
        <Button variant="primary" onClick={() => open("Nuevo artículo")}>
          Nuevo artículo
        </Button>
      </PageHeader>
      <div className="detail-layout">
        <section className="panel">
          <div className="tabs">
            {["all", "low", "out", "blocked"].map((key) => (
              <button
                key={key}
                className={filter === key ? "active" : ""}
                onClick={() => setFilter(key)}
              >
                {key === "all" ? "Todos" : labels[key as keyof typeof labels]}{" "}
                <span>
                  {scoped.filter((i) => key === "all" || i.st === key).length}
                </span>
              </button>
            ))}
          </div>
          <div className="toolbar">
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Buscar artículo o SKU"
            />
            <select
              aria-label="Categoría"
              value={category}
              onChange={(e) => setCategory(e.target.value)}
            >
              <option value="all">Todas las categorías</option>
              {[...new Set(scoped.map((i) => i.cat))].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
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
                {rows.map((i) => (
                  <tr
                    key={`${i.warehouse}:${i.sku}`}
                    className={selected === i ? "selected-row" : ""}
                  >
                    <td>
                      <button
                        className="text-left"
                        onClick={() => {
                          const p = new URLSearchParams(params);
                          p.set("item", `${i.warehouse}:${i.sku}`);
                          setParams(p);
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
          {rows.length === 0 && <Empty />}
          <div className="table-footer">
            {rows.length} artículos · Ordenados por estado
          </div>
        </section>
        {selected && (
          <aside className="panel detail-pane" aria-label="Detalle de artículo">
            <div className="panel-heading">
              <div>
                <h2>{selected.name}</h2>
                <small className="font-mono subtle">{selected.sku}</small>
              </div>
              <Icon name="inventory" />
            </div>
            <div className="detail-body">
              <Badge tone={states[selected.st].tone}>
                {states[selected.st].label}
              </Badge>
              <p className="detail-label mt-3">
                {selected.sku} · EAN {selected.ean || "8437021990014"}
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
                <h3>En otros almacenes de Norvia</h3>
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
                      <WarehouseBadge code={i.warehouse} />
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
                <Link className="btn btn-primary" to="/transfers/new">
                  Crear traspaso
                </Link>
              </div>
            </div>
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
                await warehouseConsumer.mutate((d) => {
                  if (action === "Ajustar stock" && selected) {
                    recordMovement(d, {
                      warehouse: selected.warehouse,
                      sku: selected.sku,
                      itemName: selected.name,
                      type: "Ajuste",
                      qty: Number(data.get("qty")),
                      origin: selected.loc,
                      destination: selected.loc,
                      note: String(data.get("note")),
                    });
                    return;
                  }
                  const entries =
                    action === "Importar artículos"
                      ? JSON.parse(String(data.get("json")))
                      : [
                          {
                            sku: data.get("sku"),
                            name: data.get("name"),
                            cat: data.get("cat"),
                            loc: data.get("loc"),
                            warehouse: data.get("warehouse"),
                            disp: Number(data.get("disp")),
                            min: Number(data.get("min")),
                            unitCost:
                              data.get("unitCost") === ""
                                ? undefined
                                : Number(data.get("unitCost")),
                          },
                        ];
                  if (!Array.isArray(entries) || !entries.length)
                    throw Error("Introduce una lista de artículos.");
                  for (const entry of entries) {
                    if (
                      ["sku", "name", "cat", "loc", "warehouse"].some(
                        (k) => typeof entry[k] !== "string" || !entry[k].trim(),
                      ) ||
                      !warehouses.some((w) => w.code === entry.warehouse) ||
                      !Number.isInteger(entry.disp) ||
                      entry.disp < 0 ||
                      !Number.isInteger(entry.min) ||
                      entry.min < 0
                    )
                      throw Error(
                        "Comprueba los campos y las cantidades de cada artículo.",
                      );
                    if (
                      d.items.some(
                        (i) =>
                          i.sku === entry.sku.trim() &&
                          i.warehouse === entry.warehouse,
                      )
                    )
                      throw Error(
                        `El SKU ${entry.sku} ya existe en ${entry.warehouse}.`,
                      );
                    if (
                      entry.unitCost !== undefined &&
                      (!Number.isFinite(Number(entry.unitCost)) ||
                        Number(entry.unitCost) < 0)
                    )
                      throw Error("El coste unitario no es válido.");
                    const item: InventoryItem & { warehouse: string } = {
                      sku: entry.sku.trim(),
                      name: entry.name.trim(),
                      cat: entry.cat.trim(),
                      loc: entry.loc.trim(),
                      warehouse: entry.warehouse,
                      disp: entry.disp,
                      min: entry.min,
                      res: 0,
                      max: 0,
                      more: 0,
                      o: [0, 0, 0],
                      ean: "",
                      unitCost:
                        entry.unitCost === undefined
                          ? undefined
                          : Number(entry.unitCost),
                      st: "ok",
                    };
                    item.st = stockStatus(item);
                    d.items.push(item);
                  }
                });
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
                  placeholder={
                    '[{"sku":"NUEVO","name":"Artículo","cat":"Material","loc":"A-01","warehouse":"MAD-01","disp":10,"min":2}]'
                  }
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
                    defaultValue={warehouse === "all" ? "MAD-01" : warehouse}
                  >
                    {warehouses.map((w) => (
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
