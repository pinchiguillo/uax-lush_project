import { Link } from "react-router-dom";
import { Avatar, Badge, Icon, Kpi, PageHeader, Panel } from "@estiba/ui";
import { events } from "../data";
export function Dashboard() {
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
          action={<Badge tone="warning">5</Badge>}
        >
          {[
            [
              "Cobro fallido de Transportes Ferrán",
              "La tarjeta ha caducado y van 2 intentos de 4. El siguiente es el miércoles 28 oct.",
              "Ver cobro",
              "/billing",
            ],
            [
              "Frío Levante lleva 3 días suspendida",
              "No ha pagado la factura de septiembre tras 4 intentos. Si no se resuelve, pasa a baja el 22 nov.",
              "Ver cobro",
              "/billing",
            ],
            [
              "La prueba de Mercado Hostelero del Sur termina el viernes",
              "Usan 3 de 3 almacenes y ya han importado 1.840 artículos. Lleva la cuenta Óscar Pita.",
              "Ver organización",
              "/organizations/ORG-0518",
            ],
            [
              "Agroval Cooperativa pide más personas",
              "Tienen 9 de 10 en el plan Profesional. Lo pidió Jorgina Sala, su administradora, el viernes por correo.",
              "Ver organización",
              "/organizations/ORG-0398",
            ],
            [
              "Tienes una sesión de soporte abierta en Norvia Distribución",
              "En solo lectura, como Lucía Martín. Quedan 18 min.",
              "Ver vista previa de soporte",
              "/support-preview",
            ],
          ].map(([t, d, label, to], i) => (
            <div key={t} className="attention-row">
              <Icon
                name={i < 2 ? "danger" : "warning"}
                className={i < 2 ? "danger" : "warning"}
              />
              <div>
                <h3>{t}</h3>
                <p>{d}</p>
                <Link className="text-link" to={to}>
                  {label}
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
                  {[
                    ["Mercado Hostelero del Sur", "30 oct", 4],
                    ["Conservas Arnela", "3 nov", 2],
                    ["Logística Duero", "5 nov", 3],
                    ["Talleres Iruña", "6 nov", 1],
                    ["Hortícola del Segura", "9 nov", 0],
                  ].map(([name, date, n]) => (
                    <tr key={name}>
                      <td>
                        {name}
                        <small>Profesional</small>
                      </td>
                      <td>{date}</td>
                      <td>
                        <div className="flex gap-1">
                          {[0, 1, 2, 3].map((i) => (
                            <span
                              key={i}
                              className="w-5 h-1.5 rounded"
                              style={{
                                background:
                                  i < Number(n)
                                    ? "var(--success)"
                                    : "var(--bg-muted)",
                              }}
                            />
                          ))}
                        </div>
                        <small>{n} de 4</small>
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
