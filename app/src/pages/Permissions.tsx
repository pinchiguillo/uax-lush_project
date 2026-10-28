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
const initial = [
  {
    name: "Lucía Martín",
    job: "Administradora",
    role: "Administración",
    wh: [
      "Administración",
      "Administración",
      "Administración",
      "Administración",
    ],
    last: "Ahora",
  },
  {
    name: "Jorge Ruiz",
    job: "Responsable de almacén",
    role: "Responsable",
    wh: ["Solo consulta", "Responsable", "Solo consulta", "Sin acceso"],
    last: "Hace 3 h",
  },
  {
    name: "Marta Castro",
    job: "Responsable de almacén",
    role: "Responsable",
    wh: ["Solo consulta", "Sin acceso", "Responsable", "Sin acceso"],
    last: "Hace 1 h",
  },
  {
    name: "Ana Soler",
    job: "Operaria",
    role: "Operario",
    wh: ["Operario", "Sin acceso", "Sin acceso", "Sin acceso"],
    last: "Hace 26 min",
  },
  {
    name: "Pablo Gil",
    job: "Operario",
    role: "Operario",
    wh: ["Operario", "Solo consulta", "Sin acceso", "Sin acceso"],
    last: "Hace 2 h",
  },
  {
    name: "Diego Vidal",
    job: "Solo consulta",
    role: "Solo consulta",
    wh: ["Solo consulta", "Solo consulta", "Solo consulta", "Solo consulta"],
    last: "Ayer",
  },
];
import { roleLevels, allowedWarehouseRoles } from "../permissions";
export function Permissions() {
  const [people, setPeople] = useState(initial),
    [q, setQ] = useState(""),
    [invite, setInvite] = useState(false),
    [message, setMessage] = useState("");
  return (
    <>
      <PageHeader title="Configuración" subtitle="Norvia Distribución">
        <Button icon="plus" variant="primary" onClick={() => setInvite(true)}>
          Invitar persona
        </Button>
      </PageHeader>
      <Panel title="Usuarios y permisos">
        <div className="p-5">
          <h2>Quién puede trabajar en cada almacén</h2>
          <p className="muted mt-2">
            El rol en la organización marca el máximo; en cada almacén puedes
            darlo igual o menor.
          </p>
          <p className="text-xs subtle mt-2">
            Los cambios en esta demo solo afectan a la vista actual.
          </p>
        </div>
        <div className="toolbar">
          <SearchInput value={q} onChange={setQ} placeholder="Buscar persona" />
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
                .filter((p) => p.name.toLowerCase().includes(q.toLowerCase()))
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
                          <span className="muted text-xs">Administración</span>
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
