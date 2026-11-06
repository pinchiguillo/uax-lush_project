import { useMemo } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import {
  Avatar,
  Badge,
  ExportButton,
  Icon,
  Kpi,
  PageHeader,
  Panel,
  WarehouseBadge,
} from "@estiba/ui";
import {
  useWarehouse,
  stockStatus,
  inventoryValue,
} from "../consumers/warehouse";

export function Dashboard() {
  const {
    warehouses: baseWarehouses,
    items,
    movements,
    lots,
    shipments,
    receipts,
    updatedAt,
    operationalPolicy,
  } = useWarehouse();
  const navigate = useNavigate();

  const warehouses = useMemo(() => {
    const itemsByWh = new Map<string, typeof items>();
    for (const item of items) {
      const list = itemsByWh.get(item.warehouse);
      if (list) list.push(item);
      else itemsByWh.set(item.warehouse, [item]);
    }
    const ordersByWh = new Map<string, typeof shipments>();
    for (const order of shipments) {
      const list = ordersByWh.get(order.warehouse);
      if (list) list.push(order);
      else ordersByWh.set(order.warehouse, [order]);
    }
    return baseWarehouses
      .filter((w) => w.active !== false)
      .map((w) => {
        const stock = itemsByWh.get(w.code) || [];
        const orders = ordersByWh.get(w.code) || [];
        return {
          ...w,
          shipped: orders.filter((s) => s.status === "Expedido").length,
          packed: orders.filter((s) => s.status === "Empaquetado").length,
          picking: orders.filter((s) => s.status === "En picking").length,
          pending: orders.filter((s) => s.status === "Pendiente").length,
          late: orders.filter((s) => s.status === "Con retraso").length,
          low: stock.filter((i) => stockStatus(i) === "low").length,
          out: stock.filter((i) => stockStatus(i) === "out").length,
          rec: String(
            receipts.filter(
              (r) => r.warehouse === w.code && r.status === "Confirmada",
            ).length,
          ),
        };
      });
  }, [baseWarehouses, items, shipments, receipts]);

  const [params] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";
  const rows = warehouses.filter((w) => scope === "all" || w.code === scope);
  const scopedItems = useMemo(
    () => items.filter((i) => scope === "all" || i.warehouse === scope),
    [items, scope],
  );
  const valuation = useMemo(() => inventoryValue(scopedItems), [scopedItems]);
  const dashboardActivity = useMemo(
    () =>
      movements
        .filter((m) => scope === "all" || m.warehouse === scope)
        .slice(0, 5)
        .map((m) => [
          m.operator,
          `${m.type}: ${m.qty} uds de ${m.itemName} en ${m.warehouse}`,
          `${m.date} ${m.time}`,
          `/movements?warehouse=${encodeURIComponent(m.warehouse)}&movement=${encodeURIComponent(m.id)}`,
        ]),
    [movements, scope],
  );
  const dashboardAttention: string[][] = [];
  const out = scopedItems.filter((i) => stockStatus(i) === "out").length;
  const late = rows.reduce((n, w) => n + w.late, 0);
  const expiring = lots.filter(
    (l) =>
      (scope === "all" || l.warehouse === scope) &&
      l.daysLeft >= 0 &&
      l.daysLeft <= operationalPolicy.urgentExpiryDays,
  ).length;
  const query = scope === "all" ? "" : `?warehouse=${scope}`;
  if (out)
    dashboardAttention.push([
      "danger",
      `${out} artículos sin stock`,
      "Revisa las existencias por almacén.",
      "Ver inventario",
      `/inventory${query}`,
    ]);
  if (late)
    dashboardAttention.push([
      "warning",
      `${late} expediciones con retraso`,
      "Revisa las órdenes pendientes de salida.",
      "Ver expediciones",
      `/shipments${query}`,
    ]);
  if (expiring)
    dashboardAttention.push([
      "warning",
      `${expiring} lotes caducan en los próximos ${operationalPolicy.urgentExpiryDays} días`,
      "Prioriza la salida de los lotes vigentes.",
      "Ver lotes",
      `/lots${query}`,
    ]);

  return (
    <>
      <PageHeader
        title="Panel"
        subtitle={
          scope === "all"
            ? `Vista consolidada de ${warehouses.length} almacenes`
            : `Vista del almacén ${scope}`
        }
      >
        <span className="subtle text-xs self-center">
          Actualizado:{" "}
          {new Date(updatedAt).toLocaleTimeString("es-ES", {
            hour: "2-digit",
            minute: "2-digit",
          })}
        </span>
      </PageHeader>
      <div className="kpi-grid">
        <Kpi
          label="Valor del inventario"
          value={valuation.amount.toLocaleString("es-ES", {
            style: "currency",
            currency: "EUR",
          })}
          note={
            valuation.missing
              ? `${valuation.missing} artículos pendientes de valorar`
              : "Disponible y reservado, valorados a coste unitario"
          }
        />
        <Kpi
          label="Ocupación media"
          value={`${Math.round(rows.reduce((n, w) => n + w.occ, 0) / (rows.length || 1))} %`}
          note={`${rows.filter((w) => w.occ > operationalPolicy.occupancyWarningPct).length} almacenes por encima del ${operationalPolicy.occupancyWarningPct} %`}
          warning
        />
        <Kpi
          label="Expediciones registradas"
          value={`${rows.reduce((n, w) => n + w.shipped, 0)}`}
          note={`${rows.reduce((n, w) => n + w.late, 0)} con retraso`}
          warning
        />
        <Kpi
          label="Artículos bajo mínimo"
          value={`${rows.reduce((n, w) => n + w.low, 0)}`}
          note={`${rows.reduce((n, w) => n + w.out, 0)} sin stock`}
          warning
        />
      </div>
      <div className="split-layout">
        <Panel
          title="Requiere atención"
          action={<Badge tone="warning">{dashboardAttention.length}</Badge>}
        >
          {dashboardAttention.length === 0 && (
            <p className="p-5 muted">No hay alertas pendientes.</p>
          )}
          {dashboardAttention.map(([tone, title, description, cta, to]) => (
            <Link className="attention-row" key={title} to={to}>
              <Icon
                name={tone === "danger" ? "danger" : "warning"}
                className={tone}
              />
              <div>
                <h3>{title}</h3>
                <p>{description}</p>
                <span className="text-link">
                  {cta}
                  <Icon name="next" size={14} />
                </span>
              </div>
            </Link>
          ))}
        </Panel>
        <Panel title="Actividad reciente">
          {dashboardActivity.map(([name, action, time, to]) => (
            <Link className="activity-row" key={to} to={to}>
              <Avatar name={name} />
              <div>
                <p>
                  <strong>{name}</strong> {action}
                </p>
                <small>{time}</small>
              </div>
            </Link>
          ))}
          <Link className="panel-footer" to="/movements">
            Ver todos los movimientos
          </Link>
        </Panel>
      </div>
      <Panel
        title="Almacenes"
        action={
          <div className="flex items-center gap-3">
            <span className="subtle text-xs">Expedido / total registrado</span>
            <ExportButton
              filename="almacenes.csv"
              title="Resumen operativo de almacenes"
              filters={
                scope === "all"
                  ? "Todos los almacenes activos"
                  : `Almacén: ${scope}`
              }
              rows={() => [
                ["Almacén", "Ocupación", "Expedidas"],
                ...rows.map((w) => [w.code, String(w.occ), String(w.shipped)]),
              ]}
            />
          </div>
        }
      >
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Almacén",
                  "Ocupación",
                  "Expediciones registradas",
                  "Con retraso",
                  "Recepciones",
                  "Bajo mínimo",
                  "Sin stock",
                  "",
                ].map((s, i) => (
                  <th key={i}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((w) => (
                <tr
                  key={w.code}
                  className="cursor-pointer"
                  onClick={() => navigate(`/inventory?warehouse=${w.code}`)}
                >
                  <td>
                    <WarehouseBadge code={w.code} colorIndex={warehouses.find((warehouse) => warehouse.code === w.code)?.n} /> <strong>{w.name}</strong>
                    <small>
                      {w.city}, {w.locs}
                    </small>
                  </td>
                  <td>
                    <span
                      className={
                        w.occ >= operationalPolicy.occupancyCriticalPct ? "danger" : w.occ >= operationalPolicy.occupancyWarningPct ? "warning" : ""
                      }
                    >
                      {w.occ} %
                    </span>
                    <div className="capacity">
                      <span
                        style={{
                          width: `${w.occ}%`,
                          background:
                            w.occ >= operationalPolicy.occupancyCriticalPct
                              ? "var(--danger)"
                              : w.occ >= operationalPolicy.occupancyWarningPct
                                ? "var(--warning-solid)"
                                : undefined,
                        }}
                      />
                    </div>
                  </td>
                  <td>
                    {w.shipped} / {w.shipped + w.packed + w.picking + w.pending}
                    <div className="capacity flex">
                      {[w.shipped, w.packed, w.picking, w.pending].map(
                        (n, i) => (
                          <span
                            key={i}
                            style={{
                              width: `${(100 * n) / (w.shipped + w.packed + w.picking + w.pending || 1)}%`,
                              background: [
                                "var(--stage-shipped)",
                                "var(--stage-packed)",
                                "var(--stage-picking)",
                                "var(--stage-pending)",
                              ][i],
                            }}
                          />
                        ),
                      )}
                    </div>
                  </td>
                  <td>
                    <Badge tone="warning">{w.late}</Badge>
                  </td>
                  <td>{w.rec}</td>
                  <td>{w.low}</td>
                  <td>{w.out ? <Badge tone="danger">{w.out}</Badge> : "0"}</td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <Link
                      aria-label={`Abrir ${w.code}`}
                      to={`/inventory?warehouse=${w.code}`}
                    >
                      <Icon name="next" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>
    </>
  );
}
