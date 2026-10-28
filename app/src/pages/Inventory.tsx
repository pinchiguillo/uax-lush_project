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
import { items } from "../data";
const states: Record<
  string,
  { label: string; tone: "danger" | "warning" | "success" | "neutral" }
> = {
  out: { label: "Sin stock", tone: "danger" },
  low: { label: "Bajo mínimo", tone: "warning" },
  ok: { label: "En stock", tone: "success" },
  blocked: { label: "Bloqueado", tone: "neutral" },
};
export function Inventory() {
  const [params, setParams] = useSearchParams(),
    [q, setQ] = useState(""),
    [filter, setFilter] = useState("all"),
    [category, setCategory] = useState("all"),
    [notice, setNotice] = useState("");
  const selected = items.find(
    (i) => i.sku === (params.get("item") || "CJ-6040-DC"),
  );
  const warehouse = params.get("warehouse") || "MAD-01";
  const rows = items.filter(
    (i) =>
      (filter === "all" || i.st === filter) &&
      (category === "all" || i.cat === category) &&
      `${i.name} ${i.sku}`.toLowerCase().includes(q.toLowerCase()),
  );
  const choose = (sku: string) => {
    const p = new URLSearchParams(params);
    p.set("item", sku);
    setParams(p);
  };
  return (
    <>
      <PageHeader
        title="Inventario"
        subtitle={`${warehouse} · ${warehouse === "MAD-01" ? "Coslada · " : ""}Vista previa del catálogo`}
      >
        <Button
          icon="download"
          onClick={() =>
            downloadCsv("inventario.csv", [
              ["SKU", "Artículo", "Disponible"],
              ...rows.map((i) => [i.sku, i.name, String(i.disp)]),
            ])
          }
        >
          Exportar
        </Button>
        <Button
          icon="upload"
          onClick={() =>
            setNotice(
              "La importación de artículos se conectará a la API de inventario.",
            )
          }
        >
          Importar
        </Button>
        <Button
          icon="plus"
          variant="primary"
          onClick={() =>
            setNotice(
              "La creación de artículos necesita el contrato de inventario del backend.",
            )
          }
        >
          Nuevo artículo
        </Button>
      </PageHeader>
      {warehouse !== "MAD-01" && (
        <p className="alert mb-4">
          La referencia de inventario contiene datos de MAD-01. Se muestra ese
          catálogo de ejemplo; el stock por almacén se conectará con la API.
        </p>
      )}
      <div className="detail-layout">
        <section className="panel">
          <div className="tabs">
            {[
              ["all", "Todos"],
              ["low", "Bajo mínimo"],
              ["out", "Sin stock"],
              ["blocked", "Bloqueado"],
            ].map(([key, label]) => (
              <button
                key={key}
                className={filter === key ? "active" : ""}
                onClick={() => setFilter(key)}
              >
                {label}{" "}
                <span className="ml-1 subtle">
                  {items.filter((i) => key === "all" || i.st === key).length}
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
              <option value="all">Categoría</option>
              {[...new Set(items.map((i) => i.cat))].map((c) => (
                <option key={c}>{c}</option>
              ))}
            </select>
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Artículo</th>
                  <th>Ubicación</th>
                  <th>Disponible</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((i) => (
                  <tr
                    key={i.sku}
                    className={selected?.sku === i.sku ? "selected-row" : ""}
                  >
                    <td>
                      <button
                        className="text-left"
                        onClick={() => choose(i.sku)}
                      >
                        <strong>{i.name}</strong>
                        <small className="font-mono">
                          {i.sku} · {i.cat}
                        </small>
                      </button>
                    </td>
                    <td className="font-mono">
                      {i.loc}
                      {i.more > 0 && <small>+{i.more} ubicaciones</small>}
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
            {rows.length} artículos de ejemplo · Ordenados por estado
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
              <p className="detail-label mt-3">EAN {selected.ean}</p>
              <section>
                <h3>Stock en MAD-01</h3>
                <div className="grid grid-cols-3 gap-3 mt-4">
                  {[
                    ["Disponible", selected.disp],
                    ["Reservado", selected.res],
                    ["Total", selected.disp + selected.res],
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
                {selected.o.map((n, i) => (
                  <div
                    key={i}
                    className="flex justify-between py-3 border-b border-line"
                  >
                    <WarehouseBadge code={["BCN-02", "VLC-03", "SVQ-04"][i]} />
                    <span>{n.toLocaleString("es-ES")} uds</span>
                  </div>
                ))}
              </section>
              <section>
                <h3>Ubicaciones en MAD-01</h3>
                <p className="my-3 font-mono">{selected.loc}</p>
                <Link
                  to={`/map?location=${selected.loc}`}
                  className="text-link"
                >
                  Ver en el mapa <Icon name="arrow" size={14} />
                </Link>
              </section>
              <div className="flex flex-wrap gap-2">
                <Button
                  onClick={() =>
                    setNotice(
                      "El ajuste de stock necesita autorización y persistencia en el backend.",
                    )
                  }
                >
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
      {notice && (
        <Modal
          title="Acción pendiente de conexión"
          onClose={() => setNotice("")}
        >
          <p>{notice}</p>
          <Button className="mt-5" onClick={() => setNotice("")}>
            Entendido
          </Button>
        </Modal>
      )}
    </>
  );
}
