import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Avatar,
  Badge,
  Button,
  Modal,
  PageHeader,
  Panel,
  SearchInput,
  WarehouseBadge,
  useDebouncedValue,
} from "@estiba/ui";
import {
  useWarehouse,
  useWarehouseSelector,
  selectAllowedWarehouseRoles,
  warehouseConsumer,
  runConsumerAction,
  normalizeSearch,
} from "../consumers/warehouse";
import { StatusTabs } from "../components";

export function Permissions() {
  const { people, warehouses, settings, planSummary, legalRequirementsSpec, roleDescriptions, roleLevels, rolePolicy, pickingMethods } = useWarehouse();
  const [params, setParams] = useSearchParams();
  const requestedTab = params.get("tab");
  const requestedAction = params.get("action");
  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 150);
  const [localInvite, setLocalInvite] = useState(false);
  const invite = localInvite || requestedAction === "invite";
  const setInvite = (next: boolean) => {
    setLocalInvite(next);
    if (!next && params.has("action")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("action");
      setParams(nextParams, { replace: true });
    }
  };
  const [editingPerson, setEditingPerson] = useState<
    (typeof people)[number] | null
  >(null);
  const allowedRoles = useWarehouseSelector((state) => selectAllowedWarehouseRoles(state, editingPerson?.role ?? ""));
  const [draftRoles, setDraftRoles] = useState<string[]>([]);
  const [warehouseModal, setWarehouseModal] = useState<{
    mode: "create" | "edit";
    code?: string;
    name?: string;
    city?: string;
    locs?: string;
  } | null>(null);
  const [message, setMessage] = useState("");
  const [localTab, setLocalTab] = useState<
    "people" | "general" | "warehouses" | "billing"
  >("people");
  const tab: "people" | "general" | "warehouses" | "billing" =
    requestedTab === "general" ||
    requestedTab === "warehouses" ||
    requestedTab === "billing" ||
    requestedTab === "people"
      ? requestedTab
      : localTab;
  const setTab = (next: "people" | "general" | "warehouses" | "billing") => {
    setLocalTab(next);
    if (params.has("tab")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("tab");
      setParams(nextParams, { replace: true });
    }
  };

  const openPersonModal = (person: (typeof people)[number]) => {
    setEditingPerson(person);
    setDraftRoles(
      warehouses.map((_, idx) => person.wh[idx] || rolePolicy.noAccess),
    );
  };

  return (
    <>
      <PageHeader title="Configuración" subtitle={settings.name}>
        <Button icon="plus" variant="primary" onClick={() => setInvite(true)}>
          Invitar persona
        </Button>
      </PageHeader>

      {message && (
        <p role="status" className="alert mb-4">
          {message}
        </p>
      )}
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
                Pulsa en una persona o en «Editar permisos» para modificar sus
                accesos por almacén de forma segura.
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
                    {warehouses.map((w) => (
                      <th key={w.code}>
                        <WarehouseBadge code={w.code} colorIndex={warehouses.find((warehouse) => warehouse.code === w.code)?.n} />
                      </th>
                    ))}
                    <th>Último acceso</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {people
                    .filter((p) =>
                      normalizeSearch(`${p.name} ${p.job} ${p.role}`).includes(
                        normalizeSearch(debouncedQ),
                      ),
                    )
                    .map((p) => (
                      <tr
                        key={p.name}
                        className="cursor-pointer"
                        onClick={() => openPersonModal(p)}
                      >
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
                        {warehouses.map((w, i) => {
                          const role = p.wh[i] || rolePolicy.noAccess;
                          return (
                            <td key={w.code}>
                              {p.role === rolePolicy.administrator ? (
                                <span className="muted text-xs">
                                  {rolePolicy.administrator}
                                </span>
                              ) : (
                                <Badge
                                  tone={
                                    role === rolePolicy.noAccess
                                      ? "neutral"
                                      : role === rolePolicy.manager
                                        ? "primary"
                                        : "success"
                                  }
                                >
                                  {role}
                                </Badge>
                              )}
                            </td>
                          );
                        })}
                        <td>{p.last}</td>
                        <td onClick={(e) => e.stopPropagation()}>
                          {p.role !== rolePolicy.administrator && (
                            <Button
                              aria-label={`Editar permisos de ${p.name}`}
                              onClick={() => openPersonModal(p)}
                            >
                              Editar permisos
                            </Button>
                          )}
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </Panel>
          <div className="mt-6">
            <Panel title="Qué permite cada rol">
              <div className="grid md:grid-cols-2 gap-6 p-5">
                {roleDescriptions.map(([r, d]) => (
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
        <Panel
          title="Datos fiscales y preferencias de la organización"
          action={<Badge tone="primary">{legalRequirementsSpec.reference}</Badge>}
        >
          <form
            className="p-6 max-w-2xl space-y-4"
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              void runConsumerAction(
                () =>
                  warehouseConsumer.saveGeneralSettings({
                    name: String(form.get("name")),
                    legalName: String(form.get("legalName")),
                    taxId: String(form.get("taxId")),
                    address: String(form.get("address")),
                    cutoff: String(form.get("cutoff")),
                    picking: String(form.get("picking")),
                    fefo: pickingMethods.find((method) => method.value === form.get("picking"))?.fefo ?? settings.fefo,
                  }),
                setMessage,
              );
            }}
          >
            {legalRequirementsSpec.fields.map((field) => (
              <label className="form-field" key={field.key}>
                {field.label}
                <input
                  name={field.key}
                  required
                  placeholder={field.placeholder}
                  pattern={field.pattern}
                  defaultValue={settings[field.key]}
                />
                <small>{field.helperText}</small>
              </label>
            ))}
            <div className="grid md:grid-cols-2 gap-4">
              <label className="form-field">
                Hora de corte de expediciones por defecto
                <input name="cutoff" required defaultValue={settings.cutoff} />
              </label>
              <label className="form-field">
                Criterio de salida de lotes
                <select name="picking" defaultValue={pickingMethods.find((method) => method.fefo === settings.fefo)?.value}>
                  {pickingMethods.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}
                </select>
              </label>
            </div>
            <Button type="submit" variant="primary">
              Guardar configuración
            </Button>
          </form>
        </Panel>
      )}

      {tab === "warehouses" && (
        <Panel
          title={`Almacenes de la organización (${warehouses.length} de ${planSummary.maxWarehouses} del ${planSummary.name})`}
          action={
            <Button
              icon="plus"
              variant="primary"
              disabled={warehouses.length >= planSummary.maxWarehouses}
              onClick={() =>
                setWarehouseModal({
                  mode: "create",
                  code: "",
                  name: "",
                  city: "",
                  locs: "",
                })
              }
            >
              Añadir almacén
            </Button>
          }
        >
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
                  <th>Acciones</th>
                </tr>
              </thead>
              <tbody>
                {warehouses.map((w) => {
                  const isActive = w.active !== false;
                  return (
                    <tr key={w.code}>
                      <td>
                        <WarehouseBadge code={w.code} colorIndex={warehouses.find((warehouse) => warehouse.code === w.code)?.n} />
                      </td>
                      <td>
                        <strong>{w.name}</strong>
                      </td>
                      <td>{w.city}</td>
                      <td>{w.locs}</td>
                      <td>{w.occ} %</td>
                      <td>
                        <Badge tone={isActive ? "success" : "neutral"}>
                          {isActive ? "Operativo" : "Inactivo"}
                        </Badge>
                      </td>
                      <td>
                        <div className="flex gap-2">
                          <Button
                            onClick={() =>
                              setWarehouseModal({
                                mode: "edit",
                                code: w.code,
                                name: w.name,
                                city: w.city,
                                locs: w.locs,
                              })
                            }
                          >
                            Editar
                          </Button>
                          <Button
                            onClick={() =>
                              void runConsumerAction(
                                () =>
                                  warehouseConsumer.toggleWarehouseStatus(
                                    w.code,
                                  ),
                                setMessage,
                              )
                            }
                          >
                            {isActive ? "Desactivar" : "Activar"}
                          </Button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Panel>
      )}

      {tab === "billing" && (
        <Panel title="Suscripción y facturación">
          <div className="p-6 space-y-4">
            <div className="flex flex-wrap justify-between items-center gap-4 pb-4 border-b border-line">
              <div>
                <h3>{planSummary.name}</h3>
                <p className="muted text-sm mt-1">{planSummary.description}</p>
              </div>
              <Badge tone="success">{planSummary.status}</Badge>
            </div>
            <div className="grid md:grid-cols-2 gap-6">
              <div>
                <p className="detail-label">Almacenes en uso</p>
                <p className="text-xl font-bold mt-1">
                  {warehouses.length} de {planSummary.maxWarehouses}
                </p>
              </div>
              <div>
                <p className="detail-label">Personas activas</p>
                <p className="text-xl font-bold mt-1">
                  {people.length} de {planSummary.maxPeople}
                </p>
              </div>
            </div>
          </div>
        </Panel>
      )}

      {editingPerson && (
        <Modal
          title={`Permisos por almacén · ${editingPerson.name}`}
          onClose={() => setEditingPerson(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void runConsumerAction(
                () =>
                  warehouseConsumer.updatePersonRoles(
                    editingPerson.name,
                    draftRoles,
                  ),
                setMessage,
              ).then((ok) => {
                if (ok) setEditingPerson(null);
              });
            }}
          >
            <p className="muted text-sm mb-4">
              Rol general en la organización:{" "}
              <strong>{editingPerson.role}</strong>
            </p>
            {editingPerson.role === rolePolicy.administrator ? (
              <p className="alert mb-4">
                Las personas con rol de {rolePolicy.administrator} tienen acceso completo a
                todos los almacenes de la organización.
              </p>
            ) : (
              <div className="space-y-3">
                {warehouses.map((w, idx) => (
                  <label className="form-field" key={w.code}>
                    <span>
                      <WarehouseBadge code={w.code} colorIndex={warehouses.find((warehouse) => warehouse.code === w.code)?.n} /> {w.name} ({w.city})
                    </span>
                    <select
                      aria-label={`Permiso de ${editingPerson.name} en ${w.code}`}
                      value={draftRoles[idx] || rolePolicy.noAccess}
                      onChange={(e) =>
                        setDraftRoles(
                          draftRoles.map((r, j) =>
                            j === idx ? e.target.value : r,
                          ),
                        )
                      }
                    >
                      {allowedRoles.map((r) => (
                        <option key={r} value={r}>
                          {r}
                        </option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
            )}
            <div className="flex justify-end gap-2 mt-5">
              <Button type="button" onClick={() => setEditingPerson(null)}>
                Cancelar
              </Button>
              {editingPerson.role !== rolePolicy.administrator && (
                <Button variant="primary" type="submit">
                  Guardar permisos
                </Button>
              )}
            </div>
          </form>
        </Modal>
      )}

      {warehouseModal && (
        <Modal
          title={
            warehouseModal.mode === "create"
              ? "Añadir almacén"
              : `Editar almacén ${warehouseModal.code}`
          }
          onClose={() => setWarehouseModal(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              void runConsumerAction(
                () =>
                  warehouseConsumer.saveWarehouse({
                    code:
                      warehouseModal.mode === "edit"
                        ? warehouseModal.code!
                        : String(form.get("code")),
                    name: String(form.get("name")),
                    city: String(form.get("city")),
                    locs: String(form.get("locs")),
                    editingCode:
                      warehouseModal.mode === "edit"
                        ? warehouseModal.code
                        : undefined,
                  }),
                setMessage,
              ).then((ok) => {
                if (ok) setWarehouseModal(null);
              });
            }}
          >
            <label className="form-field">
              Código del almacén
              <input
                name="code"
                required
                disabled={warehouseModal.mode === "edit"}
                placeholder="Código del almacén"
                defaultValue={warehouseModal.code}
              />
            </label>
            <label className="form-field">
              Nombre del centro
              <input
                name="name"
                required
                placeholder="Nombre del centro"
                defaultValue={warehouseModal.name}
              />
            </label>
            <label className="form-field">
              Ciudad / Provincia
              <input
                name="city"
                required
                placeholder="Ciudad o provincia"
                defaultValue={warehouseModal.city}
              />
            </label>
            <label className="form-field">
              Capacidad de ubicaciones
              <input
                name="locs"
                required
                placeholder="Capacidad de ubicaciones"
                defaultValue={warehouseModal.locs}
              />
            </label>
            <div className="flex justify-end gap-2 mt-5">
              <Button type="button" onClick={() => setWarehouseModal(null)}>
                Cancelar
              </Button>
              <Button variant="primary" type="submit">
                Guardar almacén
              </Button>
            </div>
          </form>
        </Modal>
      )}

      {invite && (
        <Modal title="Invitar persona" onClose={() => setInvite(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const form = new FormData(e.currentTarget);
              const email = String(form.get("email"));
              const role = String(form.get("role"));
              void runConsumerAction(
                () => warehouseConsumer.invitePerson(email, role),
                setMessage,
              );
            }}
          >
            <label className="form-field">
              Correo electrónico
              <input name="email" required type="email" />
            </label>
            <label className="form-field">
              Rol
              <select name="role">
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
              Registrar invitación
            </Button>
          </form>
        </Modal>
      )}
    </>
  );
}
