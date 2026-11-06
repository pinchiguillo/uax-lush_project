import { useMemo, useState } from "react";
import { Link, useParams, useSearchParams } from "react-router-dom";
import {
  useBrand,
  Avatar,
  Badge,
  Button,
  Empty,
  ExportButton,
  Icon,
  Kpi,
  Modal,
  PageHeader,
  Panel,
  SearchInput,
  useDebouncedValue,
} from "@estiba/ui";
import {
  useBackoffice,
  useBackofficeSelector,
  selectBillingMetrics,
  backofficeConsumer,
  normalizeSearch,
} from "../consumers/backoffice";

export function Billing() {
  const { invoices, platformSettings } = useBackoffice();
  const metrics = useBackofficeSelector(selectBillingMetrics);
  const [params] = useSearchParams(),
    [q, setQ] = useState(params.get("organization") || ""),
    [tab, setTab] = useState("Fallidos"),
    [message, setMessage] = useState("");
  const debouncedQ = useDebouncedValue(q, 150);
  const rows = useMemo(() => {
    const needle = normalizeSearch(debouncedQ);
    return invoices.filter(
      (f) =>
        (!needle || normalizeSearch(f.org).includes(needle)) &&
        (tab === "Todas" || (tab === "Fallidos" && (f.status === "Fallida" || f.status === "Reintentando")) || (tab === "Pendientes" && f.status === "Pendiente") || (tab === "Pagadas" && f.status === "Pagada")),
    );
  }, [invoices, debouncedQ, tab]);

  return (
    <>
      <PageHeader
        title="Facturas y cobros"
        subtitle="Lo que no se ha podido cobrar y lo que falta por cobrar"
      >
        <ExportButton
          filename="facturas.csv"
          title="Facturas y cobros pendientes"
          filters={`Pestaña: ${tab}${debouncedQ ? ` · Organización: "${debouncedQ}"` : ""}`}
          rows={() => [
            ["Factura", "Organización", "Importe"],
            ...rows.map((f) => [f.code, f.org, String(f.amount)]),
          ]}
        />
      </PageHeader>
      <div className="kpi-grid">
        {metrics.map((metric) => <Kpi key={metric.label} {...metric} />)}
      </div>
      {message && (
        <p className="alert mb-5" role="status">
          {message}
        </p>
      )}
      <section className="panel">
        <div className="tabs">
          {["Fallidos", "Pendientes", "Pagadas", "Todas"].map((t) => (
            <button
              key={t}
              type="button"
              className={t === tab ? "active" : ""}
              onClick={() => setTab(t)}
            >
              {t === "Fallidos" ? "Cobros fallidos" : t}
            </button>
          ))}
        </div>
        <div className="toolbar">
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder="Buscar organización"
          />
        </div>
        <p className="px-5 pb-4 muted text-sm">
          El cobro se reintenta a los {platformSettings.retryDays} días de emitir la factura.
        </p>
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                {[
                  "Factura",
                  "Organización",
                  "Importe",
                  "Motivo del fallo",
                  "Intentos",
                  "Próximo intento",
                  "Estado",
                  "Acciones",
                ].map((t) => (
                  <th key={t}>{t}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((f) => (
                <tr key={f.code}>
                  <td>
                    <strong className="font-mono">{f.code}</strong>
                    <small>Emitida el {f.date}</small>
                  </td>
                  <td>
                    {f.orgId ? (
                      <Link
                        className="text-link"
                        to={`/organizations/${f.orgId}`}
                      >
                        {f.org}
                      </Link>
                    ) : (
                      f.org
                    )}
                  </td>
                  <td>
                    {f.amount.toLocaleString("es-ES", {
                      style: "currency",
                      currency: "EUR",
                    })}
                  </td>
                  <td>{f.reason}</td>
                  <td>{f.attempts} de {platformSettings.maxInvoiceAttempts}</td>
                  <td>{f.next || "Sin más intentos"}</td>
                  <td>
                    <Badge tone={f.next ? "warning" : "danger"}>
                      {f.status}
                    </Badge>
                  </td>
                  <td>
                    <Button
                      disabled={!f.next}
                      onClick={() => {
                        void backofficeConsumer
                          .retryInvoice(f.code)
                          .catch((err) => {
                            setMessage(
                              err instanceof Error
                                ? err.message
                                : "No se pudo reintentar el cobro.",
                            );
                          });
                      }}
                    >
                      Reintentar ahora
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        {!rows.length && (
          <Empty title="Sin facturas de ejemplo en esta vista" />
        )}
        <p className="table-footer">
          Importes con IVA. Los cobros sin más intentos requieren revisión.
        </p>
      </section>
    </>
  );
}

export function Audit() {
  const brand = useBrand();
  const { events, auditPeriods, platformSettings } = useBackoffice();
  const [q, setQ] = useState(""),
    [period, setPeriod] = useState(platformSettings.defaultAuditPeriod),
    [who, setWho] = useState("all"),
    [type, setType] = useState("all");
  const debouncedQ = useDebouncedValue(q, 150);
  const rows = useMemo(() => {
    const needle = normalizeSearch(debouncedQ);
    return events.filter(
      (e) =>
        e.age < period &&
        (who === "all" || e.name === who) &&
        (type === "all" || e.type === type) &&
        (!needle ||
          normalizeSearch(`${e.org} ${e.action} ${e.ticket}`).includes(needle)),
    );
  }, [events, period, who, type, debouncedQ]);

  return (
    <>
      <PageHeader
        title="Auditoría"
        subtitle={`Todo lo que hace el equipo de ${brand.name} en las cuentas de los clientes. No se puede editar ni borrar.`}
      >
        <ExportButton
          filename="auditoria.csv"
          title="Registro inmutable de auditoría"
          filters={`Periodo: ${period} días · Quién: ${who} · Tipo: ${type}${debouncedQ ? ` · Búsqueda: "${debouncedQ}"` : ""}`}
          rows={() => [
            ["Quién", "Acción", "Motivo"],
            ...rows.map((e) => [e.name, e.action, e.reason]),
          ]}
        />
      </PageHeader>
      <section className="panel">
        <div className="toolbar">
          <div className="flex gap-2">
            {auditPeriods.map(({ days: n, label }) => (
              <Button
                key={n}
                variant={period === n ? "primary" : "default"}
                onClick={() => setPeriod(Number(n))}
              >
                {label}
              </Button>
            ))}
          </div>
          <SearchInput
            value={q}
            onChange={setQ}
            placeholder="Organización, acción o ticket"
          />
          <select
            aria-label="Quién"
            value={who}
            onChange={(e) => setWho(e.target.value)}
          >
            <option value="all">Quién</option>
            {[...new Set(events.map((e) => e.name))].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
          <select
            aria-label="Tipo de acción"
            value={type}
            onChange={(e) => setType(e.target.value)}
          >
            <option value="all">Tipo de acción</option>
            {[...new Set(events.map((e) => e.type))].map((n) => (
              <option key={n}>{n}</option>
            ))}
          </select>
        </div>
        {rows.map((e) => (
          <article key={e.action} className="audit-event">
            <span className="font-mono subtle text-xs">{e.time}</span>
            <Avatar name={e.name} />
            <div>
              <p>
                <strong>{e.name}</strong> {e.action}
              </p>
              <div className="flex gap-2 my-3">
                <Badge>{e.type}</Badge>
                <span className="muted text-sm">{e.mode}</span>
              </div>
              <p className="muted text-sm">
                {e.ticket && (
                  <strong className="font-mono">{e.ticket} · </strong>
                )}
                {e.reason}
              </p>
            </div>
          </article>
        ))}
        {!rows.length && <Empty />}
        <p className="table-footer">
          {rows.length} acciones de ejemplo. Fin del registro disponible.
        </p>
      </section>
    </>
  );
}

export function People() {
  const { people, organizations, personAccess } = useBackoffice();
  const [q, setQ] = useState(""),
    [selectedId, setSelectedId] = useState(people[0]?.id ?? ""),
    [modal, setModal] = useState(false),
    [reason, setReason] = useState(""),
    [message, setMessage] = useState("");
  const debouncedQ = useDebouncedValue(q, 150);
  const rows = useMemo(() => {
    const needle = normalizeSearch(debouncedQ);
    return people.filter(
      (p) => !needle || normalizeSearch(`${p.name} ${p.email}`).includes(needle),
    );
  }, [people, debouncedQ]);

  const sel = rows.find((person) => person.id === selectedId) ?? rows[0];
  const access = sel ? personAccess[sel.id] : undefined;

  return (
    <>
      <PageHeader
        title="Personas"
        subtitle={`${people.length} personas en ${organizations.length} organizaciones`}
      />
      <div className="detail-layout">
        <section className="panel">
          <div className="toolbar">
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Buscar por nombre o correo"
            />
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Persona</th>
                  <th>Organizaciones</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((p) => (
                  <tr
                    className={`cursor-pointer ${p.id === sel?.id ? "selected-row" : ""}`}
                    key={p.id}
                    onClick={() => {
                      setSelectedId(p.id);
                      setMessage("");
                    }}
                  >
                    <td>
                      <button
                        type="button"
                        className="flex gap-2 items-center text-left"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSelectedId(p.id);
                          setMessage("");
                        }}
                      >
                        <Avatar name={p.name} />
                        <span>
                          <strong>{p.name}</strong>
                          <small>{p.email}</small>
                        </span>
                      </button>
                    </td>
                    <td>
                      {p.org}
                      <small>{p.role}</small>
                    </td>
                    <td>
                      <Badge
                        tone={
                          p.status === "Activa"
                            ? "success"
                            : p.status === "Bloqueada"
                              ? "danger"
                              : "neutral"
                        }
                      >
                        {p.status}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {!rows.length && <Empty />}
        </section>
        {sel && <Panel title={sel.name}>
          <div className="p-5">
            <p className="muted">{sel.email}</p>
            <Badge>{sel.status}</Badge>
            {access?.alert && <p className="alert mt-5">{access.alert}</p>}
            <h3 className="mt-6 mb-4">Acceso</h3>
            <dl className="space-y-4">
              <div>
                <dt className="detail-label">Verificación en dos pasos</dt>
                <dd>
                  {sel.mfa ? "Activa, con app de autenticación" : "Sin activar"}
                </dd>
              </div>
              <div>
                <dt className="detail-label">Sesiones abiertas</dt>
                <dd>
                  {access?.sessions.length ? `${access.sessions.length}: ${access.sessions.join(", ")}` : "Sin sesiones registradas"}
                </dd>
              </div>
            </dl>
            <h3 className="mt-6">Organizaciones y permisos</h3>
            <p className="mt-3">{sel.org}</p>
            <p className="muted">{sel.role}</p>
            <Button
              variant="primary"
              className="mt-6"
              disabled={!sel.mfa}
              onClick={() => {
                setModal(true);
                setReason("");
                setMessage("");
              }}
            >
              Restablecer la verificación
            </Button>
          </div>
        </Panel>}
      </div>
      {modal && sel && (
        <Modal
          title="Restablecer la verificación en dos pasos"
          onClose={() => setModal(false)}
        >
          <p className="muted mb-5">
            Tendrá que configurarla de nuevo la próxima vez que entre. Sus
            sesiones abiertas se cerrarán.
          </p>
          <div className="flex gap-3 items-center mb-5">
            <Avatar name={sel.name} />
            <div>
              <strong>{sel.name}</strong>
              <small className="block muted">{sel.email}</small>
            </div>
          </div>
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void backofficeConsumer
                .resetPersonMfa(sel.id, reason)
                .catch((err) => {
                  setMessage(
                    err instanceof Error
                      ? err.message
                      : "No se pudo restablecer la verificación.",
                  );
                });
            }}
          >
            <label className="form-field">
              Motivo
              <textarea
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <small>
                Queda en Auditoría y en el registro de actividad de la
                organización.
              </small>
            </label>
            {message && (
              <p className="alert mb-4" role="status">
                {message}
              </p>
            )}
            <div className="flex justify-end gap-2">
              <Button type="button" onClick={() => setModal(false)}>
                Cancelar
              </Button>
              <Button type="submit" variant="danger" disabled={!reason.trim()}>
                Restablecer la verificación
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}

export function SupportSetup() {
  const brand = useBrand();
  const { organizations, supportPeopleByOrg, orgNotesById, platformSettings } = useBackoffice();
  const { id } = useParams(),
    org = organizations.find((o) => o.id === id),
    [duration, setDuration] = useState(Number(platformSettings.defaultSupportDuration)),
    [reason, setReason] = useState(""),
    [person, setPerson] = useState(""),
    [message, setMessage] = useState("");
  if (!org) return <Empty title="Organización no incluida en la demo" />;
  const candidates = supportPeopleByOrg[org.id] ?? [];
  const selectedPerson = candidates.find((candidate) => candidate.id === person) ?? candidates[0];
  const pinnedNotes = (orgNotesById[org.id] ?? []).filter((note) => note.pinned);
  return (
    <>
      <PageHeader title="Entrar como soporte" subtitle={org.name} />
      <div className="max-w-2xl mx-auto">
        <Panel title="Entrar como soporte">
          <div className="p-6">
            <p className="muted mb-6">
              Verás {brand.name} como la ve la persona que elijas, con sus
              mismos permisos. Al terminar vuelves a esta ficha.
            </p>
            <div className="flex gap-3 items-center mb-5">
              <Avatar name={org.name} />
              <div>
                <strong>{org.name}</strong>
                <p className="subtle font-mono text-xs">{org.id}</p>
              </div>
            </div>
            {pinnedNotes.map((note, index) => <p key={index} className="alert mb-6">Nota fijada de {note.author}: {note.text}</p>)}
            <label className="form-field">
              Ver la aplicación como
              <select
                value={selectedPerson?.id ?? ""}
                onChange={(e) => setPerson(e.target.value)}
                disabled={!candidates.length}
              >
                {candidates.map((person) => <option key={person.id} value={person.id}>{person.name}, {person.role}</option>)}
              </select>
            </label>
            <label className="form-field">
              Motivo
              <textarea
                required
                value={reason}
                onChange={(e) => setReason(e.target.value)}
              />
              <small>
                Queda en Auditoría y en el registro de actividad de la
                organización.
              </small>
            </label>
            <fieldset>
              <legend className="font-semibold mb-3">Duración</legend>
              <div className="flex gap-2">
                {platformSettings.supportDurations.map((n) => (
                  <Button
                    key={n}
                    variant={n === duration ? "primary" : "default"}
                    onClick={() => setDuration(n)}
                  >
                    {n} min
                  </Button>
                ))}
              </div>
            </fieldset>
            <p className="mt-6 font-semibold">
              Permitir cambios durante la sesión
            </p>
            <p className="muted text-sm mt-2">
              {platformSettings.supportEditPolicy}
            </p>
            <Button
              className="mt-3"
              onClick={() =>
                setMessage(
                  "La autorización de soporte avanzado necesita el backend. No se han concedido permisos.",
                )
              }
            >
              Pedir autorización
            </Button>
            {message && (
              <p role="status" className="alert mt-5">
                {message}
              </p>
            )}
            <div className="flex flex-wrap justify-end gap-2 mt-7">
              <Link className="btn" to={`/organizations/${id}`}>
                Cancelar
              </Link>
              <Button
                variant="primary"
                disabled={!reason.trim() || !selectedPerson}
                onClick={() =>
                  setMessage(
                    `No se ha iniciado ninguna sesión. La vista como ${selectedPerson?.name} durante ${duration} minutos requiere autorización, caducidad y auditoría en el servidor.`,
                  )
                }
              >
                Entrar en solo lectura
              </Button>
            </div>
            <Link className="text-link mt-5" to="/support-preview">
              Ver el diseño de una sesión de ejemplo
            </Link>
          </div>
        </Panel>
      </div>
    </>
  );
}

export function SupportPreview() {
  const { supportSessions } = useBackoffice();
  const session = supportSessions[0];
  if (!session) return <Empty title="Sin sesión de soporte disponible" />;
  return (
    <>
      <div className="support-banner">
        <Icon name="audit" />
        <span>Sesión de soporte de ejemplo en <strong>{session.organizationName}</strong>: vista de {session.person}</span>
        <Badge>{session.mode}</Badge>
        <span>Quedan {session.remainingMinutes} min (ejemplo)</span>
        <Link className="btn" to={`/organizations/${session.organizationId}`}>Terminar vista previa</Link>
      </div>
      <PageHeader title="Panel" subtitle={`Vista consolidada de ${session.warehouseCount} almacenes · No hay una sesión de soporte real`} />
      <div className="kpi-grid">{session.metrics.map((metric) => <Kpi key={metric.label} {...metric} />)}</div>
      <Panel title="Requiere atención">
        {session.alerts.map((alert) => <div className="attention-row" key={alert.title}>
          <Icon name={alert.tone} className={alert.tone} />
          <div><h3>{alert.title}</h3><p>{alert.detail}</p></div>
        </div>)}
      </Panel>
    </>
  );
}
