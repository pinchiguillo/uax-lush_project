import { useMemo, useState } from "react";
import {
  Link,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import {
  useBrand,
  Avatar,
  Badge,
  Button,
  Empty,
  ExportButton,
  Icon,
  Modal,
  PageHeader,
  Panel,
  SearchInput,
  WarehouseBadge,
  useDebouncedValue,
} from "@estiba/ui";
import {
  useBackoffice,
  backofficeConsumer,
  statusTone,
  normalizeSearch,
} from "../consumers/backoffice";

export function Organizations() {
  const { organizations } = useBackoffice();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams(),
    [q, setQ] = useState(""),
    [plan, setPlan] = useState("all"),
    [near, setNear] = useState(false),
    [dialog, setDialog] = useState(false);
  const debouncedQ = useDebouncedValue(q, 150);
  const status = params.get("status") || "Todas";
  const rows = useMemo(() => {
    const needle = normalizeSearch(debouncedQ);
    return organizations.filter(
      (o) =>
        (status === "Todas" || o.status === status) &&
        (plan === "all" || o.plan === plan) &&
        (!near ||
          o.warehouses / o.maxWh >= 0.9 ||
          o.people / o.maxPeople >= 0.9) &&
        (!needle ||
          normalizeSearch(`${o.name} ${o.id} ${o.cif}`).includes(needle)),
    );
  }, [organizations, status, plan, near, debouncedQ]);

  return (
    <>
      <PageHeader
        title="Organizaciones"
        subtitle="151 organizaciones cliente, 120 activas · muestra de 8 organizaciones"
      >
        <ExportButton
          filename="organizaciones.csv"
          title="Directorio de organizaciones cliente"
          filters={`Estado: ${status} · Plan: ${plan}${near ? " · Cerca del límite" : ""}${debouncedQ ? ` · Búsqueda: "${debouncedQ}"` : ""}`}
          rows={() => [
            ["Organización", "Plan", "Estado"],
            ...rows.map((o) => [o.name, o.plan, o.status]),
          ]}
        />
        <Button variant="primary" icon="plus" onClick={() => setDialog(true)}>
          Crear organización
        </Button>
      </PageHeader>
      <section className="panel">
        <div className="tabs">
          {[
            "Todas",
            "Activa",
            "En prueba",
            "Cobro fallido",
            "Suspendida",
            "Baja",
          ].map((s) => (
            <button
              key={s}
              type="button"
              className={s === status ? "active" : ""}
              onClick={() => setParams(s === "Todas" ? {} : { status: s })}
            >
              {s}
            </button>
          ))}
        </div>
        <div className="toolbar">
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder="Buscar organización, código o CIF"
          />
          <select
            aria-label="Plan"
            value={plan}
            onChange={(e) => setPlan(e.target.value)}
          >
            <option value="all">Plan</option>
            {["Básico", "Profesional", "Empresa"].map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          <label className="check-field">
            <input
              type="checkbox"
              checked={near}
              onChange={(e) => setNear(e.target.checked)}
            />
            Cerca del límite
          </label>
        </div>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Organización",
                  "Plan",
                  "Estado",
                  "Almacenes",
                  "Personas",
                  "Alta",
                  "Última actividad",
                  "Gestor de cuenta",
                  "",
                ].map((s, i) => (
                  <th key={i}>{s}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((o) => (
                <tr
                  key={o.id}
                  className="cursor-pointer"
                  onClick={() => navigate(`/organizations/${o.id}`)}
                >
                  <td>
                    <Link
                      className="font-semibold text-link"
                      to={`/organizations/${o.id}`}
                      onClick={(e) => e.stopPropagation()}
                    >
                      {o.name}
                    </Link>
                    <small>
                      {o.id} · CIF {o.cif}
                    </small>
                  </td>
                  <td>{o.plan}</td>
                  <td>
                    <Badge tone={statusTone(o.status)}>{o.status}</Badge>
                  </td>
                  <td>
                    {o.warehouses} / {o.maxWh}
                    <div className="capacity">
                      <span
                        style={{ width: `${(100 * o.warehouses) / o.maxWh}%` }}
                      />
                    </div>
                  </td>
                  <td>
                    {o.people} / {o.maxPeople}
                  </td>
                  <td>{o.joined}</td>
                  <td>{o.last}</td>
                  <td>
                    <div className="flex items-center gap-2">
                      <Avatar name={o.owner} />
                      {o.owner}
                    </div>
                  </td>
                  <td onClick={(e) => e.stopPropagation()}>
                    <Link
                      to={`/organizations/${o.id}`}
                      aria-label={`Abrir ${o.name}`}
                    >
                      <Icon name="next" />
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && <Empty />}
        <div className="table-footer">
          Mostrando {rows.length} organizaciones de ejemplo.
        </div>
      </section>
      {dialog && (
        <Modal title="Crear organización" onClose={() => setDialog(false)}>
          <p>
            El flujo de alta no está incluido en los diseños de referencia. Se
            implementará junto con la API de organizaciones.
          </p>
        </Modal>
      )}
    </>
  );
}

export function OrganizationDetail() {
  const brand = useBrand();
  const { organizations, events, orgNotesById, orgWarehousesById } =
    useBackoffice();
  const { id } = useParams(),
    org = organizations.find((o) => o.id === id),
    [tab, setTab] = useState("Resumen"),
    [notice, setNotice] = useState(""),
    [note, setNote] = useState(""),
    [adding, setAdding] = useState(false);
  if (!org) return <Empty title="Organización no incluida en la demo" />;
  const norvia = org.id === "ORG-0412";
  const notes = orgNotesById[org.id] || [];
  const warehouses = orgWarehousesById[org.id] || [];

  return (
    <>
      <Link className="text-link mb-4" to="/organizations">
        <Icon name="back" size={14} />
        Organizaciones
      </Link>
      <PageHeader
        title={org.name}
        subtitle={`${org.id} · Plan ${org.plan}, cliente desde el ${org.joined}. Lleva la cuenta ${org.owner}.`}
      >
        <Button onClick={() => setAdding(true)}>Añadir nota</Button>
        <Button
          onClick={() =>
            setNotice("El cambio de plan requiere la API de facturación.")
          }
        >
          Cambiar de plan
        </Button>
        <Link
          className="btn btn-primary"
          to={`/organizations/${org.id}/support/new`}
        >
          Entrar como soporte
        </Link>
      </PageHeader>
      <Badge tone={statusTone(org.status)}>{org.status}</Badge>
      <div className="tabs mb-6 mt-4">
        {[
          "Resumen",
          "Almacenes",
          "Personas",
          "Cobros",
          "Actividad",
          "Notas internas",
        ].map((t) => (
          <button
            key={t}
            type="button"
            className={tab === t ? "active" : ""}
            onClick={() => setTab(t)}
          >
            {t}
          </button>
        ))}
      </div>
      {tab === "Cobros" ? (
        <Panel title="Cobros">
          <div className="p-6">
            <Link
              className="text-link"
              to={`/billing?organization=${encodeURIComponent(org.name)}`}
            >
              Ver facturas y cobros de {org.name}
              <Icon name="arrow" />
            </Link>
          </div>
        </Panel>
      ) : tab === "Personas" ? (
        <Panel title="Personas">
          <div className="p-6">
            <Link className="text-link" to="/people">
              Abrir búsqueda de personas
            </Link>
          </div>
        </Panel>
      ) : (
        <div className="split-layout">
          <div className="space-y-6">
            {tab === "Resumen" && (
              <Panel
                title="Uso del plan"
                action={<Badge>Plan {org.plan}</Badge>}
              >
                <div className="grid grid-cols-2 gap-8 p-5">
                  {[
                    ["Almacenes", org.warehouses, org.maxWh],
                    ["Personas", org.people, org.maxPeople],
                  ].map(([label, n, max]) => (
                    <div key={label}>
                      <p className="muted">{label}</p>
                      <p className="text-2xl font-bold my-3">
                        {n} <small className="muted">/ {max}</small>
                      </p>
                      <div className="capacity w-full!">
                        <span
                          style={{
                            width: `${(100 * Number(n)) / Number(max)}%`,
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              </Panel>
            )}
            {(tab === "Resumen" || tab === "Almacenes") && (
              <Panel title="Almacenes">
                {warehouses.length > 0 ? (
                  <div className="table-scroll">
                    <table>
                      <thead>
                        <tr>
                          <th>Almacén</th>
                          <th>Ubicaciones</th>
                          <th>Ocupación</th>
                          <th>Personas</th>
                        </tr>
                      </thead>
                      <tbody>
                        {warehouses.map((w) => (
                          <tr key={w.code}>
                            <td>
                              <WarehouseBadge code={w.code} /> {w.name}
                            </td>
                            <td>{w.locs}</td>
                            <td>{w.occ} %</td>
                            <td>{w.people}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <Empty
                    title="Sin detalle de almacenes en esta demo"
                    detail="La referencia incluye el detalle completo de Norvia Distribución."
                  />
                )}
              </Panel>
            )}
            {(tab === "Resumen" || tab === "Actividad") && (
              <Panel title="Actividad reciente">
                {events
                  .filter((e) => e.org === org.name)
                  .map((e) => (
                    <div className="activity-row" key={e.action}>
                      <Avatar name={e.name} />
                      <div>
                        <p>
                          <strong>{e.name}</strong> {e.action}
                        </p>
                        <small>
                          {e.mode} · {e.time}
                        </small>
                      </div>
                    </div>
                  ))}
                <Link to="/audit" className="panel-footer">
                  Ver toda la actividad
                </Link>
              </Panel>
            )}
          </div>
          <div className="space-y-6">
            {tab === "Resumen" && (
              <Panel title="Datos de la empresa">
                <div className="p-5 space-y-4">
                  <div>
                    <p className="detail-label">Razón social</p>
                    <p>
                      {org.name}
                      {norvia ? ", S.L." : ""}
                    </p>
                  </div>
                  <div>
                    <p className="detail-label">CIF</p>
                    <p>{org.cif}</p>
                  </div>
                  <div>
                    <p className="detail-label">Provincia</p>
                    <p>{org.province}</p>
                  </div>
                  {norvia && (
                    <>
                      <div>
                        <p className="detail-label">Dirección fiscal</p>
                        <p>Av. de la Industria 14, 28823 Coslada (Madrid)</p>
                      </div>
                      <div>
                        <p className="detail-label">Contacto principal</p>
                        <p>Lucía Martín</p>
                        <a
                          className="text-link"
                          href="mailto:lucia.martin@example.com"
                        >
                          lucia.martin@example.com
                        </a>
                      </div>
                    </>
                  )}
                </div>
              </Panel>
            )}
            {(tab === "Resumen" || tab === "Notas internas") && (
              <Panel
                title="Notas internas"
                action={
                  <Button variant="ghost" onClick={() => setAdding(true)}>
                    Añadir
                  </Button>
                }
              >
                <p className="px-5 pt-4 subtle text-xs">
                  Solo las ve el equipo de {brand.name}. Cambios locales de
                  demo.
                </p>
                {notes.map((n, i) => (
                  <div key={i} className="p-5 border-b border-line">
                    <small className="muted">
                      {i === 0 ? "Fijada · " : ""}Sara Llorente
                    </small>
                    <p className="mt-2 text-sm">{n}</p>
                  </div>
                ))}
              </Panel>
            )}
          </div>
        </div>
      )}
      {notice && (
        <Modal
          title="Acción pendiente de conexión"
          onClose={() => setNotice("")}
        >
          <p>{notice}</p>
        </Modal>
      )}
      {adding && (
        <Modal title="Añadir nota interna" onClose={() => setAdding(false)}>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (!note.trim()) return;
              if (norvia) {
                void backofficeConsumer
                  .addOrganizationNote(org.id, note)
                  .then(() => {
                    setNote("");
                    setAdding(false);
                  });
              } else
                setNotice(
                  "Las notas locales de esta demo solo están disponibles para Norvia.",
                );
            }}
          >
            <label className="form-field">
              Nota
              <textarea
                required
                value={note}
                onChange={(e) => setNote(e.target.value)}
              />
            </label>
            <Button variant="primary" type="submit">
              Guardar en la demo
            </Button>
          </form>
        </Modal>
      )}
    </>
  );
}
