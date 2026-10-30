import { useState } from "react";
import {
  Avatar,
  Badge,
  Button,
  Modal,
  PageHeader,
  Panel,
  SearchInput,
  WarehouseBadge,
} from "@estiba/ui";
import { initialPeople, warehouses } from "../data";
import { roleLevels, allowedWarehouseRoles } from "../permissions";
import { StatusTabs } from "../components";

export function Permissions() {
  const [people, setPeople] = useState(initialPeople),
    [q, setQ] = useState(""),
    [invite, setInvite] = useState(false),
    [message, setMessage] = useState(""),
    [tab, setTab] = useState<
      "people" | "general" | "warehouses" | "integrations" | "billing"
    >("people");

  return (
    <>
      <PageHeader title="Configuración" subtitle="Norvia Distribución">
        <Button icon="plus" variant="primary" onClick={() => setInvite(true)}>
          Invitar persona
        </Button>
      </PageHeader>

      <div className="panel mb-6">
        <StatusTabs
          active={tab}
          onChange={setTab}
          tabs={[
            {
              key: "people",
              label: "Usuarios y permisos",
              count: people.length,
            },
            { key: "general", label: "General" },
            {
              key: "warehouses",
              label: "Almacenes",
              count: warehouses.length,
            },
            { key: "integrations", label: "Integraciones" },
            { key: "billing", label: "Facturación" },
          ]}
        />
      </div>

      {tab === "people" && (
        <>
          <Panel title="Usuarios y permisos">
            <div className="p-5">
              <h2>Quién puede trabajar en cada almacén</h2>
              <p className="muted mt-2">
                El rol en la organización marca el máximo; en cada almacén
                puedes darlo igual o menor.
              </p>
              <p className="text-xs subtle mt-2">
                Los cambios en esta demo solo afectan a la vista actual.
              </p>
            </div>
            <div className="toolbar">
              <SearchInput
                value={q}
                onChange={setQ}
                placeholder="Buscar persona"
              />
            </div>
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Persona</th>
                    <th>Rol general</th>
                    {["MAD-01", "BCN-02", "VLC-03", "SVQ-04"].map((c) => (
                      <th key={c}>
                        <WarehouseBadge code={c} />
                      </th>
                    ))}
                    <th>Último acceso</th>
                  </tr>
                </thead>
                <tbody>
                  {people
                    .filter((p) =>
                      p.name.toLowerCase().includes(q.toLowerCase()),
                    )
                    .map((p) => (
                      <tr key={p.name}>
                        <td>
                          <div className="flex gap-2 items-center">
                            <Avatar name={p.name} />
                            <div>
                              <strong>{p.name}</strong>
                              <small>{p.job}</small>
                            </div>
                          </div>
                        </td>
                        <td>
                          <Badge>{p.role}</Badge>
                        </td>
                        {p.wh.map((role, i) => (
                          <td key={i}>
                            {p.role === "Administración" ? (
                              <span className="muted text-xs">
                                Administración
                              </span>
                            ) : (
                              <select
                                aria-label={`Permiso de ${p.name} en ${["MAD-01", "BCN-02", "VLC-03", "SVQ-04"][i]}`}
                                value={role}
                                onChange={(e) =>
                                  setPeople(
                                    people.map((x) =>
                                      x.name === p.name
                                        ? {
                                            ...x,
                                            wh: x.wh.map((r, j) =>
                                              j === i ? e.target.value : r,
                                            ),
                                          }
                                        : x,
                                    ),
                                  )
                                }
                              >
                                {allowedWarehouseRoles(p.role).map((r) => (
                                  <option key={r}>{r}</option>
                                ))}
                              </select>
                            )}
                          </td>
                        ))}
                        <td>{p.last}</td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <div className="mt-6">
            <Panel title="Qué permite cada rol">
              <div className="grid md:grid-cols-2 gap-6 p-5">
                {[
                  [
                    "Administración",
                    "Todo, en todos los almacenes, incluida la configuración, las personas y la facturación.",
                  ],
                  [
                    "Responsable",
                    "Opera el almacén, aprueba ajustes y recuentos, crea traspasos y edita la distribución.",
                  ],
                  [
                    "Operario",
                    "Recibe, ubica, reubica, prepara y expide. Propone ajustes, que aprueba un responsable.",
                  ],
                  [
                    "Solo consulta",
                    "Ve stock, mapa, movimientos e informes. No puede cambiar nada.",
                  ],
                ].map(([r, d]) => (
                  <div key={r}>
                    <h3>{r}</h3>
                    <p className="muted mt-2">{d}</p>
                  </div>
                ))}
              </div>
            </Panel>
          </div>
        </>
      )}

      {tab === "general" && (
        <Panel title="Datos fiscales y preferencias de la organización">
          <div className="p-6 max-w-2xl space-y-4">
            <label className="form-field">
              Nombre comercial
              <input defaultValue="Norvia Distribución" />
            </label>
            <div className="grid md:grid-cols-2 gap-4">
              <label className="form-field">
                Razón social
                <input defaultValue="Norvia Distribución, S.L." />
              </label>
              <label className="form-field">
                CIF
                <input defaultValue="B86412530" />
              </label>
            </div>
            <label className="form-field">
              Dirección fiscal
              <input defaultValue="Av. de la Industria 14, 28823 Coslada (Madrid)" />
            </label>
            <div className="grid md:grid-cols-2 gap-4">
              <label className="form-field">
                Hora de corte de expediciones por defecto
                <input defaultValue="13:00" />
              </label>
              <label className="form-field">
                Criterio de salida de lotes
                <select defaultValue="FEFO">
                  <option value="FEFO">FEFO (primero en caducar)</option>
                  <option value="FIFO">FIFO (primero en entrar)</option>
                </select>
              </label>
            </div>
            <p className="text-xs subtle">
              Vista previa de configuración · Los cambios requieren conexión con
              el backend.
            </p>
          </div>
        </Panel>
      )}

      {tab === "warehouses" && (
        <Panel title="Almacenes de la organización (4 de 10 del plan Empresa)">
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Código</th>
                  <th>Nombre</th>
                  <th>Ciudad</th>
                  <th>Capacidad</th>
                  <th>Ocupación</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {warehouses.map((w) => (
                  <tr key={w.code}>
                    <td>
                      <WarehouseBadge code={w.code} />
                    </td>
                    <td>
                      <strong>{w.name}</strong>
                    </td>
                    <td>{w.city}</td>
                    <td>{w.locs}</td>
                    <td>{w.occ} %</td>
                    <td>
                      <Badge tone="success">Operativo</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {tab === "integrations" && (
        <Panel title="Integraciones y conectores">
          <div className="p-5 space-y-4">
            {[
              [
                "ERP / Facturación",
                "Sincronización de albaranes de compra y pedidos de venta.",
                "Pendiente de configurar",
              ],
              [
                "Agencias de transporte (EDI / Etiquetas SSCC)",
                "Rhenus Logistics, DHL Supply Chain y Seur Industrial.",
                "En pruebas",
              ],
              [
                "Lectores RF y terminales Android",
                "API para pistolas de lectura de códigos EAN-13 y GS1-128.",
                "Activo",
              ],
            ].map(([name, desc, state]) => (
              <div
                key={name}
                className="flex flex-wrap justify-between items-center gap-4 pb-4 border-b border-line"
              >
                <div>
                  <h3>{name}</h3>
                  <p className="muted text-sm mt-1">{desc}</p>
                </div>
                <Badge tone={state === "Activo" ? "success" : "neutral"}>
                  {state}
                </Badge>
              </div>
            ))}
          </div>
        </Panel>
      )}

      {tab === "billing" && (
        <Panel title="Suscripción y facturación">
          <div className="p-6 space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-4 pb-4 border-b border-line">
              <div>
                <h3>Plan Empresa</h3>
                <p className="muted text-sm mt-1">
                  Hasta 10 almacenes y 50 personas · Renovación mensual
                </p>
              </div>
              <Badge tone="success">Al corriente de pago</Badge>
            </div>
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <p className="detail-label">Almacenes en uso</p>
                <p className="text-xl font-bold mt-1">4 de 10</p>
              </div>
              <div>
                <p className="detail-label">Personas activas</p>
                <p className="text-xl font-bold mt-1">18 de 50</p>
              </div>
            </div>
          </div>
        </Panel>
      )}

      {invite && (
        <Modal title="Invitar persona" onClose={() => setInvite(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setMessage(
                "No se ha enviado la invitación. Esta acción necesita el servicio de organizaciones.",
              );
            }}
          >
            <label className="form-field">
              Correo electrónico
              <input required type="email" />
            </label>
            <label className="form-field">
              Rol
              <select>
                {roleLevels.slice(1).map((r) => (
                  <option key={r}>{r}</option>
                ))}
              </select>
            </label>
            {message && (
              <p className="alert mb-4" role="status">
                {message}
              </p>
            )}
            <Button variant="primary" type="submit">
              Enviar invitación
            </Button>
          </form>
        </Modal>
      )}
    </>
  );
}
