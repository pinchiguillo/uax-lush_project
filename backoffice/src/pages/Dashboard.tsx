import { Link } from "react-router-dom";
import { Avatar, Badge, Icon, Kpi, PageHeader, Panel } from "@estiba/ui";
import { useBackoffice, useBackofficeSelector, selectDashboardMetrics } from "../consumers/backoffice";

export function Dashboard() {
  const { events, dashboardAttention, dashboardTrials, onboardingSteps, updatedAt } = useBackoffice();
  const metrics = useBackofficeSelector(selectDashboardMetrics);
  return (
    <>
      <PageHeader title="Inicio" subtitle={new Date(updatedAt).toLocaleDateString("es-ES")}>
        <span className="subtle text-xs">Actualizado: {new Date(updatedAt).toLocaleTimeString("es-ES")}</span>
      </PageHeader>
      <div className="kpi-grid">
        {metrics.map((metric) => <Kpi key={metric.label} {...metric} />)}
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
                Ver todas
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
                          {onboardingSteps.map((_, i) => (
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
                        <small>{trial.steps} de {onboardingSteps.length}</small>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="p-4 subtle text-xs">
              Pasos: {onboardingSteps.join(", ")}.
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
