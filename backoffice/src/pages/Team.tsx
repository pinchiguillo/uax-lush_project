import { useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  useBrand,
  Avatar,
  Badge,
  Button,
  Empty,
  ExportButton,
  Kpi,
  Modal,
  PageHeader,
  SearchInput,
  useDebouncedValue,
} from "@estiba/ui";
import {
  useBackoffice,
  backofficeConsumer,
  normalizeSearch,
} from "../consumers/backoffice";
import { ActionModal, StatusTabs } from "../components";
import type { BadgeTone, StaffRole } from "../types";

const roleTone: Record<StaffRole, BadgeTone> = {
  Administración: "primary",
  "Soporte avanzado": "warning",
  Soporte: "neutral",
  "Gestión de cuentas": "success",
};

export function Team() {
  const brand = useBrand();
  const { staffMembers, events } = useBackoffice();
  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 150);
  const [tab, setTab] = useState<"all" | StaffRole>("all");
  const [selectedId, setSelectedId] = useState(staffMembers[0].id);
  const [inviteModal, setInviteModal] = useState(false);
  const [notice, setNotice] = useState("");

  const rows = useMemo(() => {
    const needle = normalizeSearch(debouncedQ);
    return staffMembers.filter(
      (m) =>
        (tab === "all" || m.role === tab) &&
        (!needle ||
          normalizeSearch(
            `${m.name} ${m.email} ${m.department} ${m.role}`,
          ).includes(needle)),
    );
  }, [staffMembers, tab, debouncedQ]);

  const selected =
    rows.find((m) => m.id === selectedId) || rows[0] || staffMembers[0];
  const memberEvents = events.filter((e) => e.name === selected.name);

  return (
    <>
      <PageHeader
        title={`Equipo de ${brand.name}`}
        subtitle="Personal interno con acceso al backoffice, permisos de soporte y llaves de seguridad"
      >
        <ExportButton
          filename="equipo-estiba.csv"
          title={`Equipo interno de ${brand.name}`}
          filters={`Rol: ${tab}${debouncedQ ? ` · Búsqueda: "${debouncedQ}"` : ""}`}
          rows={() => [
            ["Nombre", "Correo", "Rol", "Departamento", "Cuentas", "Estado"],
            ...rows.map((m) => [
              m.name,
              m.email,
              m.role,
              m.department,
              String(m.accountsManaged),
              m.status,
            ]),
          ]}
        />
        <Button
          icon="plus"
          variant="primary"
          onClick={() => setInviteModal(true)}
        >
          Incorporar al equipo
        </Button>
      </PageHeader>

      <div className="kpi-grid">
        <Kpi
          label="Personas en el equipo"
          value={String(staffMembers.length)}
          note="100 % con verificación en dos pasos activa"
        />
        <Kpi
          label="Con soporte avanzado"
          value="2"
          note="Pueden autorizar sesiones con edición"
        />
        <Kpi
          label="Sesiones de soporte activas"
          value="1"
          note="Irene Campos en Norvia Distribución"
          warning
        />
        <Kpi
          label="Llave física FIDO2 / WebAuthn"
          value="4 de 5"
          note="Obligatoria para Soporte y Administración"
        />
      </div>

      <div className="detail-layout">
        <section className="panel">
          <StatusTabs
            active={tab}
            onChange={setTab}
            tabs={[
              { key: "all", label: "Todos", count: staffMembers.length },
              {
                key: "Soporte",
                label: "Soporte",
                count: staffMembers.filter((m) => m.role === "Soporte").length,
              },
              {
                key: "Soporte avanzado",
                label: "Soporte avanzado",
                count: staffMembers.filter((m) => m.role === "Soporte avanzado")
                  .length,
              },
              {
                key: "Gestión de cuentas",
                label: "Gestión de cuentas",
                count: staffMembers.filter(
                  (m) => m.role === "Gestión de cuentas",
                ).length,
              },
              {
                key: "Administración",
                label: "Administración",
                count: staffMembers.filter((m) => m.role === "Administración")
                  .length,
              },
            ]}
          />
          <div className="toolbar">
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Buscar por nombre, correo o departamento"
            />
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Persona</th>
                  <th>Rol interno</th>
                  <th>Seguridad</th>
                  <th>Cuentas asignadas</th>
                  <th>Última actividad</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((m) => (
                  <tr
                    key={m.id}
                    className={`cursor-pointer ${selected?.id === m.id ? "selected-row" : ""}`}
                    onClick={() => setSelectedId(m.id)}
                  >
                    <td>
                      <button
                        type="button"
                        className="flex gap-2 items-center text-left"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedId(m.id);
                        }}
                      >
                        <Avatar name={m.name} />
                        <span>
                          <strong>{m.name}</strong>
                          <small>{m.email}</small>
                        </span>
                      </button>
                    </td>
                    <td>
                      <Badge tone={roleTone[m.role]}>{m.role}</Badge>
                      <small>{m.department}</small>
                    </td>
                    <td>
                      <Badge tone={m.hardwareKey ? "success" : "warning"}>
                        {m.hardwareKey ? "FIDO2 + App" : "Solo App OTP"}
                      </Badge>
                    </td>
                    <td>
                      {m.accountsManaged > 0
                        ? `${m.accountsManaged} organizaciones`
                        : "—"}
                    </td>
                    <td>
                      <strong>{m.lastActive}</strong>
                      <small>{m.status}</small>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && <Empty />}
          <div className="table-footer">
            <span>
              Todas las acciones del equipo interno quedan registradas de forma
              inmutable en Auditoría
            </span>
          </div>
        </section>

        {selected && (
          <aside className="panel detail-pane" aria-label="Ficha de miembro">
            <div className="panel-heading">
              <div>
                <h2>{selected.name}</h2>
                <small className="font-mono subtle">{selected.id}</small>
              </div>
              <Badge tone={roleTone[selected.role]}>{selected.role}</Badge>
            </div>
            <div className="detail-body">
              <p className="muted">{selected.email}</p>
              <p className="detail-label mt-1">{selected.department}</p>

              <section>
                <h3>Estado de sesión y seguridad</h3>
                <dl className="mt-3 space-y-3">
                  <div className="flex justify-between">
                    <dt className="muted">Estado actual</dt>
                    <dd>
                      <Badge
                        tone={
                          selected.status === "De guardia"
                            ? "warning"
                            : "success"
                        }
                      >
                        {selected.status}
                      </Badge>
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Llave de seguridad</dt>
                    <dd>
                      {selected.hardwareKey
                        ? "YubiKey registrada"
                        : "Pendiente de registrar"}
                    </dd>
                  </div>
                  <div>
                    <dt className="detail-label">Sesión de soporte en curso</dt>
                    <dd className="mt-1 text-sm">{selected.activeSession}</dd>
                  </div>
                </dl>
              </section>

              <section>
                <h3>Permisos de su rol</h3>
                <ul className="mt-2 space-y-2 text-sm muted list-disc pl-4">
                  {selected.capabilities.map((cap) => (
                    <li key={cap}>{cap}</li>
                  ))}
                </ul>
              </section>

              <section>
                <h3>Acciones recientes en Auditoría</h3>
                {memberEvents.length === 0 ? (
                  <p className="muted text-sm mt-2">
                    Sin acciones auditadas en las últimas 72 horas.
                  </p>
                ) : (
                  <div className="space-y-3 mt-2">
                    {memberEvents.map((ev) => (
                      <div
                        key={ev.action}
                        className="py-2 border-b border-line text-sm"
                      >
                        <p>{ev.action}</p>
                        <small className="muted font-mono">
                          {ev.time} · {ev.ticket || ev.mode}
                        </small>
                      </div>
                    ))}
                  </div>
                )}
                <Link className="text-link mt-3" to="/audit">
                  Filtrar en Auditoría
                </Link>
              </section>

              <div className="flex flex-wrap gap-2 mt-4">
                <Button
                  onClick={() =>
                    setNotice(
                      `El cambio de rol interno para ${selected.name} exige firma de dos personas de Administración en el backend.`,
                    )
                  }
                >
                  Cambiar rol
                </Button>
                <Button
                  variant="danger"
                  onClick={() =>
                    setNotice(
                      `El cierre forzoso de sesiones de ${selected.name} requiere conexión con el servicio de identidad interna.`,
                    )
                  }
                >
                  Cerrar sesiones
                </Button>
              </div>
            </div>
          </aside>
        )}
      </div>

      {inviteModal && (
        <Modal
          title={`Incorporar persona al equipo de ${brand.name}`}
          onClose={() => setInviteModal(false)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              setInviteModal(false);
              void backofficeConsumer
                .inviteStaffMember({
                  name: String(form.get("name") || ""),
                  email: String(form.get("email") || ""),
                  role: (form.get("role") as StaffRole) || "Soporte",
                })
                .catch((err) => {
                  setNotice(
                    err instanceof Error
                      ? err.message
                      : "No se pudo enviar la invitación.",
                  );
                });
            }}
          >
            <label className="form-field">
              Nombre y apellidos
              <input name="name" required placeholder="Nombre completo" />
            </label>
            <label className="form-field">
              Correo corporativo
              <input
                name="email"
                required
                type="email"
                placeholder={`nombre@${brand.name.toLowerCase()}.internal`}
              />
            </label>
            <label className="form-field">
              Rol en el backoffice
              <select name="role" defaultValue="Soporte">
                <option value="Soporte">Soporte (solo lectura)</option>
                <option value="Soporte avanzado">Soporte avanzado</option>
                <option value="Gestión de cuentas">Gestión de cuentas</option>
                <option value="Administración">Administración</option>
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <Button type="button" onClick={() => setInviteModal(false)}>
                Cancelar
              </Button>
              <Button variant="primary" type="submit">
                Enviar invitación interna
              </Button>
            </div>
          </form>
        </Modal>
      )}

      <ActionModal notice={notice} onClose={() => setNotice("")} />
    </>
  );
}
