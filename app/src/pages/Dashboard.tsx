import { Link, useSearchParams } from "react-router-dom";
import {
  Avatar,
  Badge,
  Button,
  Icon,
  Kpi,
  PageHeader,
  Panel,
  WarehouseBadge,
  downloadCsv,
} from "@estiba/ui";
import { dashboardActivity, dashboardAttention, warehouses } from "../data";

export function Dashboard() {
  const [params] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope
    : "all";
  const rows = warehouses.filter((w) => scope === "all" || w.code === scope);
  return (
    <>
      <PageHeader
        title="Panel"
        subtitle={
          scope === "all"
            ? "Vista consolidada de los 4 almacenes, viernes 2 de octubre"
            : `Vista del almacén ${scope}`
        }
      >
        <span className="subtle text-xs self-center mr-2">
          Actualizado hace 2 min
        </span>
        <Button
          icon="download"
          onClick={() =>
            downloadCsv("almacenes.csv", [
              ["Almacén", "Ocupación", "Expedidas"],
              ...rows.map((w) => [w.code, String(w.occ), String(w.shipped)]),
            ])
          }
        >
          Exportar
        </Button>
      </PageHeader>
      <div className="kpi-grid">
        <Kpi
          label="Valor del inventario"
          value={scope === "all" ? "2,48 M€" : "—"}
          note={
            scope === "all"
              ? "+3,2 % frente a la semana pasada"
              : "Valor por almacén no disponible"
          }
        />
        <Kpi
          label="Ocupación media"
          value={`${Math.round(rows.reduce((n, w) => n + w.occ, 0) / rows.length)} %`}
          note={`${rows.filter((w) => w.occ > 85).length} almacenes por encima del 85 %`}
          warning
        />
        <Kpi
          label="Expediciones de hoy"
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
          action={<Badge tone="warning">5</Badge>}
        >
          {dashboardAttention.map(([tone, title, description, cta, to]) => (
            <div className="attention-row" key={title}>
              <Icon
                name={tone === "danger" ? "danger" : "warning"}
                className={tone}
              />
              <div>
                <h3>{title}</h3>
                <p>{description}</p>
                <Link className="text-link" to={to}>
                  {cta}
                  <Icon name="next" size={14} />
                </Link>
              </div>
            </div>
          ))}
        </Panel>
        <Panel title="Actividad reciente">
          {dashboardActivity.map(([name, action, time]) => (
            <div className="activity-row" key={name}>
              <Avatar name={name} />
              <div>
                <p>
                  <strong>{name}</strong> {action}
                </p>
                <small>{time}</small>
              </div>
            </div>
          ))}
          <Link className="panel-footer" to="/movements">
            Ver todos los movimientos
          </Link>
        </Panel>
      </div>
      <Panel
        title="Almacenes"
        action={<span className="subtle text-xs">Expedido / total de hoy</span>}
      >
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Almacén",
                  "Ocupación",
                  "Expediciones de hoy",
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
                <tr key={w.code}>
                  <td>
                    <WarehouseBadge code={w.code} /> <strong>{w.name}</strong>
                    <small>
                      {w.city}, {w.locs}
                    </small>
                  </td>
                  <td>
                    <span
                      className={
                        w.occ >= 95 ? "danger" : w.occ >= 85 ? "warning" : ""
                      }
                    >
                      {w.occ} %
                    </span>
                    <div className="capacity">
                      <span
                        style={{
                          width: `${w.occ}%`,
                          background:
                            w.occ >= 95
                              ? "var(--danger)"
                              : w.occ >= 85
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
                              width: `${(100 * n) / (w.shipped + w.packed + w.picking + w.pending)}%`,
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
                  <td>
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
