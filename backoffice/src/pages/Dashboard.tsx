import { Link } from "react-router-dom";
import { Avatar, Badge, Icon, Kpi, PageHeader, Panel } from "@estiba/ui";
import { useBackoffice } from "../consumers/backoffice";

export function Dashboard() {
  const { events, dashboardAttention, dashboardTrials } = useBackoffice();
  return (
    <>
      <PageHeader title="Inicio" subtitle="Lunes 26 de octubre">
        <span className="subtle text-xs">Actualizado hace 1 min</span>
      </PageHeader>
      <div className="kpi-grid">
        <Kpi
          label="Organizaciones activas"
          value="120"
          note="4 más que hace un mes"
        />
        <Kpi label="En prueba" value="14" note="1 termina esta semana" />
        <Kpi
          label="Cobros fallidos"
          value="6"
          note="2 llevan más de 15 días"
          warning
        />
        <Kpi
          label="Cerca del límite del plan"
          value="9"
          note="Usan el 90 % o más de sus almacenes o personas"
        />
      </div>
      <div className="split-layout">
        <Panel
          title="Requiere atención"
          action={<Badge tone="warning">{dashboardAttention.length}</Badge>}
        >
          {dashboardAttention.map((item) => (
            <div key={item.title} className="attention-row">
              <Icon name={item.tone} className={item.tone} />
              <div>
                <h3>{item.title}</h3>
                <p>{item.detail}</p>
                <Link className="text-link" to={item.to}>
                  {item.cta}
                  <Icon name="next" size={14} />
                </Link>
              </div>
            </div>
          ))}
        </Panel>
        <div className="space-y-6">
          <Panel
            title="Pruebas en curso"
            action={
              <Link className="text-link" to="/organizations?status=En+prueba">
                Ver las 14
              </Link>
            }
          >
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Organización</th>
                    <th>Termina</th>
                    <th>Puesta en marcha</th>
                  </tr>
                </thead>
                <tbody>
                  {dashboardTrials.map((trial) => (
                    <tr key={trial.name}>
                      <td>
                        {trial.name}
                        <small>{trial.plan}</small>
                      </td>
                      <td>{trial.ends}</td>
                      <td>
                        <div className="flex gap-1">
                          {[0, 1, 2, 3].map((i) => (
                            <span
                              key={i}
                              className="w-5 h-1.5 rounded"
                              style={{
                                background:
                                  i < trial.steps
                                    ? "var(--success)"
                                    : "var(--bg-muted)",
                              }}
                            />
                          ))}
                        </div>
                        <small>{trial.steps} de 4</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="p-4 subtle text-xs">
              Pasos: almacén creado, artículos importados, equipo invitado y
              primer movimiento.
            </p>
          </Panel>
          <Panel title="Últimas acciones del equipo">
            {events.map((e) => (
              <div className="activity-row" key={e.action}>
                <Avatar name={e.name} />
                <div>
                  <p>
                    <strong>{e.name}</strong> {e.action}
                  </p>
                  <small>
                    {e.time} · {e.mode}
                  </small>
                </div>
              </div>
            ))}
            <Link className="panel-footer" to="/audit">
              Ver auditoría
            </Link>
          </Panel>
        </div>
      </div>
    </>
  );
}
