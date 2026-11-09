import { useEffect, useId, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { Link, useLocation, useNavigate, useParams } from "react-router-dom";
import { EsDialog, EsEmpty, EsNotice, EsTabPanel, EsTabs, EsToast } from "../components/es";
import { BillingDetailsDialog } from "../components/BillingDetailsDialog";
import { BillingDetailsList } from "../components/BillingDetailsList";
import { ChangeOwnerDialog } from "../components/ChangeOwnerDialog";
import { CancelTransferDialog } from "../components/CancelTransferDialog";
import { ChangePlanDialog } from "../components/ChangePlanDialog";
import { ExportDataDialog } from "../components/ExportDataDialog";
import { SuspendDialog } from "../components/SuspendDialog";
import { eur, initials, usePopover } from "../components/helpers";
import { EsIcon } from "../components/icons";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import { organizationTrail } from "../consumers/filters";
import { suspendBlockedMessage } from "../consumers/organizationForm";
import { invoicePill, personPill, statusPill } from "../consumers/status";
import type {
  ActivityPart,
  OrganizationActivity,
  OrganizationNote,
  OrganizationRecord,
  OrganizationWarehouse,
} from "../types";
import "./OrganizationDetail.css";

type TabKey =
  | "summary"
  | "warehouses"
  | "people"
  | "billing"
  | "activity"
  | "notes";

type Confirm = "close";
type Manage =
  | "plan"
  | "owner"
  | "export"
  | "suspend"
  | "cancelTransfer"
  | "billing";

const fmt = (n: number) => String(n).replace(/\B(?=(\d{3})+(?!\d))/g, ".");

const pageStyle = {
  display: "flex",
  flexDirection: "column",
  gap: 20,
  minWidth: 0,
  padding: "20px 24px 40px",
} as const;

const singular: Record<string, string> = {
  almacenes: "almacén",
  personas: "persona",
};

const muted = { color: "var(--ink-tertiary)" } as const;

function ActivityText({ parts }: { parts: ActivityPart[] }) {
  return (
    <>
      {parts.map((part, i) => {
        if (typeof part === "string") return part;
        if ("code" in part)
          return (
            <span key={i} className="es-code es-code--plain">
              {part.code}
            </span>
          );
        return (
          <span key={i} className={`es-wh es-wh--${part.tone} es-wh--plain`}>
            {part.warehouse}
          </span>
        );
      })}
    </>
  );
}

function ActivityFeed({ items }: { items: OrganizationActivity[] }) {
  return (
    <ul className="bo-feed">
      {items.map((item, i) => (
        <li key={i}>
          {item.staffIcon ? (
            <span className="bo-staffdot" aria-hidden="true">
              <EsIcon name={item.staffIcon} />
            </span>
          ) : (
            <span className="es-avatar es-avatar--sm" aria-hidden="true">
              {initials(item.who)}
            </span>
          )}
          <div className="bo-feed__body">
            <span className="body-sm">
              <strong>{item.who}</strong>
              <ActivityText parts={item.text} />
            </span>
            <span className="caption" style={muted}>
              {item.meta}
            </span>
          </div>
        </li>
      ))}
    </ul>
  );
}

function WarehouseTable({ items }: { items: OrganizationWarehouse[] }) {
  return (
    <div role="region" aria-label="Almacenes" tabIndex={0} className="ficha-scroll">
      <table className="es-table ficha-table--wide" aria-labelledby="t-alm">
        <thead>
          <tr>
            <th scope="col">Almacén</th>
            <th scope="col" className="es-num">
              Ubicaciones
            </th>
            <th scope="col">Ocupación</th>
            <th scope="col" className="es-num">
              Personas
            </th>
            <th scope="col">Última actividad</th>
          </tr>
        </thead>
        <tbody>
          {items.map((w) => (
            <tr key={w.code}>
              <th scope="row" className="ficha-row-head" style={{ height: 56 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <span className={`es-wh es-wh--${w.tone}`}>{w.code}</span>
                  <div className="es-cell-title">
                    <span className="es-cell-title__main">{w.name}</span>
                    <span className="es-cell-title__sub">{w.city}</span>
                  </div>
                </div>
              </th>
              <td className="es-num">{fmt(w.locations)}</td>
              <td style={{ width: 180 }}>
                <div
                  className={`es-cap${w.occupancy >= 95 ? " es-cap--danger" : w.occupancy >= 85 ? " es-cap--warning" : ""}`}
                  role="meter"
                  aria-valuenow={w.occupancy}
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuetext={`${w.occupancy} %${w.occupancy >= 95 ? ", crítica" : w.occupancy >= 85 ? ", alta" : ""}`}
                  aria-label={`Ocupación de ${w.code}`}
                >
                  <div className="es-cap__track">
                    <div
                      className="es-cap__fill"
                      style={{ width: `${w.occupancy}%` }}
                    />
                  </div>
                  <span className="es-cap__value">{w.occupancy} %</span>
                </div>
              </td>
              <td className="es-num">{w.people}</td>
              <td>
                <span
                  className="body-sm"
                  style={{ color: "var(--ink-secondary)", whiteSpace: "nowrap" }}
                >
                  {w.last}
                </span>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function NoteBlock({ note }: { note: OrganizationNote }) {
  return (
    <li className="bo-note">
      {note.pinned ? (
        <span style={{ display: "flex", alignItems: "center", gap: 8 }}>
          <span className="es-pill">Fijada</span>
          <span className="caption" style={muted}>
            {note.author}, {note.date}
          </span>
        </span>
      ) : (
        <span className="caption" style={muted}>
          {note.author}, {note.date}
        </span>
      )}
      <p className="body-sm" style={{ margin: 0 }}>
        {note.text}
      </p>
    </li>
  );
}

export function OrganizationDetail() {
  const { id = "" } = useParams();
  const location = useLocation();
  const navigate = useNavigate();
  const state = useBackoffice();
  const [tab, setTab] = useState<TabKey>("summary");
  const tabsId = useId();
  const [confirm, setConfirm] = useState<Confirm | null>(null);
  const [notice, setNotice] = useState("");
  const [manage, setManage] = useState<Manage | null>(null);
  const [toast, setToastText] = useState("");
  // El contador fuerza un nuevo anuncio aunque el texto del aviso se repita.
  const [toastN, setToastN] = useState(0);
  const setToast = (text: string) => {
    setToastText(text);
    setToastN((n) => n + 1);
  };
  const [noteOpen, setNoteOpen] = useState(false);
  const [noteText, setNoteText] = useState("");
  const [noteError, setNoteError] = useState("");
  const noteRef = useRef<HTMLTextAreaElement>(null);
  const [saving, setSaving] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  // Al cancelar «Entrar como soporte» la ficha se remonta: devolvemos el foco
  // al enlace disparador (tras el foco al h1 de FocusOnNavigate). El estado se
  // limpia al consumirlo para que recargar o volver con atrás/adelante no repita
  // el salto de foco.
  const returnFocus = (location.state as { returnFocus?: boolean } | null)
    ?.returnFocus;
  useEffect(() => {
    if (!returnFocus) return;
    let inner = 0;
    const outer = requestAnimationFrame(() => {
      inner = requestAnimationFrame(() => {
        document.getElementById("entrar-soporte")?.focus();
        navigate(location.pathname + location.search, {
          replace: true,
          state: null,
        });
      });
    });
    return () => {
      cancelAnimationFrame(outer);
      cancelAnimationFrame(inner);
    };
  }, [returnFocus, navigate, location.pathname, location.search]);
  const {
    open: menuOpen,
    setOpen: setMenuOpen,
    ref: menuRef,
  } = usePopover({ triggerRef: menuButton });
  const manageMenuId = useId();
  const restoreFocus = useRef(false);

  const dialogOpen = confirm !== null || notice !== "" || manage !== null;
  useEffect(() => {
    if (dialogOpen) {
      restoreFocus.current = true;
    } else if (restoreFocus.current) {
      restoreFocus.current = false;
      if (!document.activeElement || document.activeElement === document.body)
        menuButton.current?.focus();
    }
  }, [dialogOpen]);

  const org: OrganizationRecord | undefined = state.organizations.find(
    (o) => o.id === id,
  );

  if (!org) {
    return (
      <main id="main" tabIndex={-1} className="page-ficha" style={pageStyle}>
        <section className="es-card">
          <EsEmpty
            icon="organization"
            title="No encontramos esta organización"
            as="h1"
            text="No hay ninguna organización con este identificador."
          >
            <Link className="es-link" to="/organizations">
              Volver a Organizaciones
            </Link>
          </EsEmpty>
        </section>
      </main>
    );
  }

  const profile = state.organizationProfiles[org.id];
  const notes = state.orgNotesById[org.id] ?? [];
  const people = state.people.filter((p) =>
    p.orgs.some((o) => o.orgId === org.id),
  );
  const invoices = state.invoices.filter((i) => i.orgId === org.id);
  const warehouses = profile?.warehouses ?? [];
  const warehouseCount = warehouses.length || org.warehouses;
  const lastInvoice = invoices.find((i) => i.status === "Pagada");
  const activity = [
    ...organizationTrail([...state.changeLog, ...state.personLog], org.id),
    ...(profile?.activity ?? []),
  ];

  const uso = [
    { label: "Almacenes", n: org.warehouses, max: org.maxWh },
    { label: "Personas", n: org.people, max: org.maxPeople },
    ...(profile
      ? [{ label: "Artículos", n: profile.articles, max: profile.maxArticles }]
      : []),
  ].map((u) => ({
    ...u,
    value: `${fmt(u.n)} de ${fmt(u.max)}`,
    pct: u.max ? Math.round((u.n / u.max) * 1000) / 10 : 0,
  }));
  const limits = uso
    .slice(0, 2)
    .map((u) => {
      const name = u.label.toLowerCase();
      return `${fmt(u.max)} ${u.max === 1 ? singular[name] : name}`;
    })
    .reduce((acc, text, i, all) =>
      i === all.length - 1 ? `${acc} y ${text}` : `${acc}, ${text}`,
    );

  const planPrice = state.organizationCatalog.plans.find(
    (p) => p.name === org.plan,
  )?.price;
  const planLabel =
    profile && planPrice !== undefined
      ? `${org.plan}, ${planPrice} € al mes más IVA`
      : org.plan;

  const suspendBlocked = suspendBlockedMessage(org.status);
  const transfer = org.transfer;

  const subtitle = `Plan ${org.plan}, cliente desde el ${org.joined}. Lleva la cuenta ${org.owner}.`;

  const openNote = () => {
    setNoteText("");
    setNoteError("");
    setNoteOpen(true);
  };

  const saveNote = async () => {
    setSaving(true);
    try {
      await backofficeConsumer.addOrganizationNote(org.id, noteText);
      setNoteOpen(false);
      setToast("Nota añadida y visible solo para el equipo de Estiba.");
    } catch (e) {
      // flushSync: el DOM ya refleja aria-invalid y el error antes de enfocar el campo.
      flushSync(() =>
        setNoteError(e instanceof Error ? e.message : "No se pudo guardar la nota."),
      );
      noteRef.current?.focus();
    } finally {
      setSaving(false);
    }
  };

  const pending = (action: string) => {
    setMenuOpen(false);
    setNotice(
      `${action} en ${org.name} necesita conexión con el backend y todavía no está disponible. No se ha cambiado nada.`,
    );
  };

  const confirmAction = () => {
    setConfirm(null);
    pending("Dar de baja la organización");
  };

  const tabs: { key: TabKey; label: string; count?: number }[] = [
    { key: "summary", label: "Resumen" },
    { key: "warehouses", label: "Almacenes", count: warehouseCount },
    { key: "people", label: "Personas", count: org.people },
    { key: "billing", label: "Cobros" },
    { key: "activity", label: "Actividad" },
    { key: "notes", label: "Notas internas", count: notes.length },
  ];

  const warehousesCard = (
    <section
      className="es-card"
      aria-labelledby="t-alm"
      style={{ overflow: "hidden" }}
    >
      <div className="es-card__head">
        <h2 className="es-card__title" id="t-alm">
          Almacenes{" "}
          <span className="es-count">{warehouseCount}</span>
        </h2>
      </div>
      {warehouses.length ? (
        <WarehouseTable items={warehouses} />
      ) : (
        <EsEmpty
          icon="inventory"
          title="Sin detalle de almacenes"
          text="Todavía no hay datos de los almacenes de esta organización."
        />
      )}
    </section>
  );

  const activityCard = (
    <section className="es-card" aria-labelledby="t-act">
      <div className="es-card__head">
        <h2 className="es-card__title" id="t-act">
          Actividad reciente
        </h2>
        <span className="es-legend">
          <span className="es-legend__item">
            <span
              className="bo-staffdot"
              aria-hidden="true"
              style={{ width: 14, height: 14 }}
            />
            Equipo de Estiba
          </span>
        </span>
      </div>
      {activity.length ? (
        <ActivityFeed items={activity} />
      ) : (
        <EsEmpty
          icon="movements"
          title="Sin actividad reciente"
          text="Aquí aparecerá lo que haga su equipo y el de Estiba."
        />
      )}
      <div className="es-card__foot">
        <Link className="es-link" to="/audit" style={{ fontSize: 13 }}>
          Ver toda la actividad
        </Link>
      </div>
    </section>
  );

  const peopleCard = (
    <section
      className="es-card"
      aria-labelledby="t-per"
      style={{ overflow: "hidden" }}
    >
      <div className="es-card__head">
        <h2 className="es-card__title" id="t-per">
          Personas{" "}
          <span className="es-count">{org.people}</span>
        </h2>
        <Link className="es-link" to="/people" style={{ fontSize: 13 }}>
          Ir al directorio de personas
        </Link>
      </div>
      {people.length ? (
        <div role="region" aria-label="Personas" tabIndex={0} className="ficha-scroll">
          <table className="es-table ficha-table--narrow" aria-labelledby="t-per">
            <thead>
              <tr>
                <th scope="col">Persona</th>
                <th scope="col">Rol</th>
                <th scope="col">Estado</th>
                <th scope="col">Última actividad</th>
              </tr>
            </thead>
            <tbody>
              {people.map((p) => {
                const link = p.orgs.find((o) => o.orgId === org.id);
                return (
                  <tr key={p.id}>
                    <th
                      scope="row"
                      className="ficha-row-head"
                      style={{ height: 56 }}
                    >
                      <div
                        style={{ display: "flex", alignItems: "center", gap: 12 }}
                      >
                        <span className="es-avatar" aria-hidden="true">
                          {initials(p.name) || <EsIcon name="mail" size="sm" />}
                        </span>
                        <div className="es-cell-title">
                          <span className="es-cell-title__main">
                            {p.name || p.email}
                          </span>
                          <span className="es-cell-title__sub">
                            {p.name ? p.email : "Sin nombre todavía"}
                          </span>
                        </div>
                      </div>
                    </th>
                    <td>{link?.role}</td>
                    <td>
                      <span className={personPill[p.status]}>{p.status}</span>
                    </td>
                    <td>
                      <span
                        className="body-sm"
                        style={{
                          color: "var(--ink-secondary)",
                          whiteSpace: "nowrap",
                        }}
                      >
                        {p.last}
                      </span>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      ) : (
        <EsEmpty
          icon="people"
          title="Sin personas en el directorio"
          text={`${org.name} tiene ${org.people} ${org.people === 1 ? "persona" : "personas"}, pero aún no hay detalle aquí.`}
        />
      )}
    </section>
  );

  const billingCard = (
    <section
      className="es-card"
      aria-labelledby="t-fac"
      style={{ overflow: "hidden" }}
    >
      <div className="es-card__head">
        <h2 className="es-card__title" id="t-fac">
          Facturas
        </h2>
        <Link className="es-link" to="/billing" style={{ fontSize: 13 }}>
          Ver todos los cobros
        </Link>
      </div>
      {invoices.length ? (
        <div role="region" aria-label="Facturas" tabIndex={0} className="ficha-scroll">
          <table className="es-table ficha-table--narrow" aria-labelledby="t-fac">
            <thead>
              <tr>
                <th scope="col">Factura</th>
                <th scope="col">Fecha</th>
                <th scope="col" className="es-num">
                  Importe
                </th>
                <th scope="col">Estado</th>
              </tr>
            </thead>
            <tbody>
              {invoices.map((inv) => (
                <tr key={inv.code}>
                  <th scope="row" className="ficha-row-head" style={{ height: 56 }}>
                    <span className="es-code es-code--plain">{inv.code}</span>
                  </th>
                  <td>{inv.date}</td>
                  <td className="es-num">
                    {eur(inv.amount)}
                  </td>
                  <td>
                    <span className={invoicePill[inv.status]}>{inv.status}</span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      ) : (
        <EsEmpty
          icon="billing"
          title="Sin facturas"
          text="Esta organización todavía no tiene facturas emitidas."
        />
      )}
    </section>
  );

  const billingDetailsCard = (
    <section className="es-card" aria-labelledby="t-datos-fact">
      <div className="es-card__head">
        <h2 className="es-card__title" id="t-datos-fact">
          Datos de facturación
        </h2>
        <button
          className="es-btn es-btn--ghost es-btn--sm"
          type="button"
          onClick={() => setManage("billing")}
        >
          Editar<span className="es-sr-only"> datos de facturación</span>
        </button>
      </div>
      <BillingDetailsList details={org.billingDetails} className="bo-dl" />
    </section>
  );

  const notesBody = notes.length ? (
    <ul role="list" className="bo-notes">
      {notes.map((n, i) => (
        <NoteBlock key={i} note={n} />
      ))}
    </ul>
  ) : (
    <EsEmpty
      icon="edit"
      title="Sin notas internas"
      text="Añade una nota para el equipo de Estiba."
    />
  );

  const notesCard = (
    <section className="es-card" aria-labelledby="t-notas">
      <div className="es-card__head">
        <h2 className="es-card__title" id="t-notas">
          Notas internas{" "}
          <span className="es-count">{notes.length}</span>
        </h2>
        <button
          className="es-btn es-btn--ghost es-btn--sm"
          type="button"
          onClick={openNote}
        >
          Añadir<span className="es-sr-only"> nota interna</span>
        </button>
      </div>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          padding: "10px 16px",
          borderBottom: "1px solid var(--line)",
          background: "var(--bg-subtle)",
          color: "var(--ink-tertiary)",
          fontSize: 12,
          lineHeight: "16px",
        }}
      >
        <EsIcon name="lock" size="sm" />
        Solo las ve el equipo de Estiba.
      </div>
      {notesBody}
    </section>
  );

  const aside = (
    <aside className="col" aria-label="Datos de la organización">
      <section className="es-card" aria-labelledby="t-datos">
        <div className="es-card__head">
          <h2 className="es-card__title" id="t-datos">
            Datos de la empresa
          </h2>
        </div>
        <dl className="bo-dl">
          <dt>Provincia</dt>
          <dd>{org.province}</dd>
          {profile && (
            <>
              <dt>Sector</dt>
              <dd>{profile.sector}</dd>
            </>
          )}
        </dl>
      </section>

      <section className="es-card" aria-labelledby="t-contacto">
        <div className="es-card__head">
          <h2 className="es-card__title" id="t-contacto">
            Contacto principal
          </h2>
        </div>
        {profile ? (
          <>
            <div
              style={{
                display: "flex",
                alignItems: "center",
                gap: 12,
                padding: 16,
              }}
            >
              <span className="es-avatar" aria-hidden="true">
                {initials(profile.contact.name)}
              </span>
              <div className="es-cell-title">
                <span className="es-cell-title__main" style={{ fontSize: 14 }}>
                  {profile.contact.name}
                </span>
                <span className="es-cell-title__sub">{profile.contact.role}</span>
              </div>
            </div>
            <div style={{ padding: "0 16px 16px" }}>
              <a href={`mailto:${profile.contact.email}`} style={{ fontSize: 13 }}>
                {profile.contact.email}
              </a>
            </div>
          </>
        ) : (
          <EsEmpty
            icon="mail"
            title="Sin contacto principal"
            text="Todavía no hay una persona de contacto registrada."
          />
        )}
      </section>

      <section className="es-card" aria-labelledby="t-cobro">
        <div className="es-card__head">
          <h2 className="es-card__title" id="t-cobro">
            Cobro
          </h2>
          {profile ? (
            <span className="es-pill es-pill--success">
              {profile.billing.status}
            </span>
          ) : (
            <span className={statusPill(org.status)}>{org.status}</span>
          )}
        </div>
        <dl className="bo-dl">
          <dt>Plan</dt>
          <dd>{planLabel}</dd>
          {profile ? (
            <>
              <dt>Próxima factura</dt>
              <dd>{profile.billing.nextInvoice}</dd>
            </>
          ) : (
            org.planNote && (
              <>
                <dt>Periodo</dt>
                <dd>{org.planNote}</dd>
              </>
            )
          )}
          <dt>Última factura</dt>
          <dd>
            {lastInvoice ? (
              <>
                <span
                  className="es-code es-code--plain"
                  style={{ color: "var(--ink)" }}
                >
                  {lastInvoice.code}
                </span>
                , pagada el {lastInvoice.date}
              </>
            ) : (
              "Sin facturas pagadas"
            )}
          </dd>
        </dl>
        <div className="es-card__foot">
          <Link
            className="es-link"
            to={`/billing?organization=${org.id}&tab=all`}
            style={{ fontSize: 13 }}
          >
            Ver sus facturas
          </Link>
        </div>
      </section>

      {billingDetailsCard}

      {notesCard}
    </aside>
  );

  const summary = (
    <div className="ficha">
      <div className="col">
        <section className="es-card" aria-labelledby="t-uso">
          <div className="es-card__head">
            <h2 className="es-card__title" id="t-uso">
              Uso del plan
            </h2>
            <span className="body-sm" style={muted}>
              Plan {org.plan}
            </span>
          </div>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(auto-fit, minmax(min(200px, 100%), 1fr))",
              gap: "20px 28px",
              padding: 16,
            }}
          >
            {uso.map((u) => (
              <div key={u.label} className="bo-use">
                <div className="bo-use__row">
                  <span className="label" style={{ color: "var(--ink-secondary)" }}>
                    {u.label}
                  </span>
                  <span className="es-num" style={{ fontSize: 13, fontWeight: 600 }}>
                    {u.value}
                  </span>
                </div>
                <div
                  className="es-cap"
                  role="meter"
                  aria-valuenow={u.n}
                  aria-valuemin={0}
                  aria-valuemax={u.max}
                  aria-valuetext={u.value}
                  aria-label={u.label}
                >
                  <div className="es-cap__track">
                    <div className="es-cap__fill" style={{ width: `${u.pct}%` }} />
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="es-card__foot">
            <span className="caption" style={muted}>
              Límites del plan {org.plan}: {limits}.
            </span>
          </div>
        </section>
        {warehousesCard}
        {activityCard}
      </div>
      {aside}
    </div>
  );

  return (
    <main id="main" tabIndex={-1} className="page-ficha" style={pageStyle}>
      <div style={{ display: "flex", flexDirection: "column", gap: 12 }}>
        <nav className="es-crumbs" aria-label="Migas de pan">
          <ol>
            <li>
              <Link to="/organizations">Organizaciones</Link>
              <EsIcon name="chevron-right" size="sm" />
            </li>
            <li>
              <span aria-current="page">{org.name}</span>
            </li>
          </ol>
        </nav>
        <div className="es-page-head" style={{ alignItems: "center" }}>
          <div
            style={{ display: "flex", alignItems: "center", gap: 14, minWidth: 0 }}
          >
            <span className="es-avatar es-avatar--org es-avatar--lg" aria-hidden="true">
              {initials(org.name)}
            </span>
            <div style={{ minWidth: 0 }}>
              <div
                style={{
                  display: "flex",
                  flexWrap: "wrap",
                  alignItems: "center",
                  gap: 10,
                }}
              >
                <h1 className="es-page-title">{org.name}</h1>
                <span className="es-code">{org.code}</span>
                <span className={statusPill(org.status)}>{org.status}</span>
              </div>
              <p className="es-page-sub" style={{ color: "var(--ink-secondary)" }}>
                {subtitle}
              </p>
            </div>
          </div>
          <div className="es-toolbar bo-head-actions">
            <button
              className="es-btn"
              type="button"
              onClick={openNote}
            >
              <EsIcon name="edit" />
              Añadir nota<span className="es-sr-only"> interna</span>
            </button>
            <div className="bo-manage" ref={menuRef}>
              <button
                ref={menuButton}
                className="es-btn"
                type="button"
                aria-expanded={menuOpen}
                aria-controls={menuOpen ? manageMenuId : undefined}
                onClick={() => setMenuOpen(!menuOpen)}
              >
                Gestionar organización
              </button>
              {menuOpen && (
                <div
                  id={manageMenuId}
                  className="es-menu bo-manage-menu"
                  role="group"
                  aria-label="Gestionar organización"
                >
                  <button
                    className="es-menu__item"
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setManage("plan");
                    }}
                  >
                    <EsIcon name="transfer" />
                    Cambiar de plan
                  </button>
                  <button
                    className="es-menu__item"
                    type="button"
                    aria-disabled={transfer ? true : undefined}
                    onClick={() => {
                      if (transfer) return;
                      setMenuOpen(false);
                      setManage("owner");
                    }}
                  >
                    <EsIcon name="people" />
                    <span className="es-menu__main">
                      Solicitar traspaso de cuenta
                      {transfer && (
                        <span className="es-menu__sub">
                          Ya hay un traspaso pendiente a {transfer.to}
                        </span>
                      )}
                    </span>
                  </button>
                  {transfer && (
                    <button
                      className="es-menu__item"
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        setManage("cancelTransfer");
                      }}
                    >
                      <EsIcon name="close" />
                      Cancelar traspaso
                    </button>
                  )}
                  <button
                    className="es-menu__item"
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setManage("export");
                    }}
                  >
                    <EsIcon name="download" />
                    Exportar sus datos
                  </button>
                  <div className="es-menu__sep" />
                  <button
                    className="es-menu__item es-menu__item--danger"
                    type="button"
                    aria-disabled={suspendBlocked ? true : undefined}
                    onClick={() => {
                      if (suspendBlocked) return;
                      setMenuOpen(false);
                      setManage("suspend");
                    }}
                  >
                    <EsIcon name="ban" />
                    <span className="es-menu__main">
                      Suspender la organización
                      {suspendBlocked && (
                        <span className="es-menu__sub">{suspendBlocked}</span>
                      )}
                    </span>
                  </button>
                  <button
                    className="es-menu__item es-menu__item--danger"
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      setConfirm("close");
                    }}
                  >
                    <EsIcon name="trash" />
                    Dar de baja
                  </button>
                </div>
              )}
            </div>
            <Link
              id="entrar-soporte"
              className="es-btn es-btn--primary"
              to={`/organizations/${org.id}/support/new`}
            >
              <EsIcon name="eye" />
              Entrar como soporte
            </Link>
          </div>
        </div>
      </div>

      {transfer && (
        <div className="es-alert es-alert--warning" role="note">
          <EsIcon name="people" />
          <div className="es-alert__body">
            <span className="es-alert__title">
              Traspaso pendiente a {transfer.to}
            </span>
            <span className="es-alert__text">
              Fecha límite: {transfer.deadline}. Se espera la confirmación de{" "}
              {org.owner}, que sigue llevando la cuenta. Si no responde antes,
              se aplicará el traspaso. Solicitado por {transfer.requestedBy} el{" "}
              {transfer.requestedOn}
              {transfer.reason ? `. Motivo: ${transfer.reason}` : ""}.
            </span>
            <div className="es-alert__actions">
              <button
                className="es-btn es-btn--sm"
                type="button"
                onClick={() => setManage("cancelTransfer")}
              >
                Cancelar traspaso
              </button>
            </div>
          </div>
        </div>
      )}

      <EsTabs
        id={tabsId}
        label="Secciones de la organización"
        tabs={tabs}
        active={tab}
        onChange={setTab}
      />

      <EsTabPanel id={tabsId} active={tab}>
        {tab === "summary" && summary}
        {tab === "warehouses" && warehousesCard}
        {tab === "people" && peopleCard}
        {tab === "billing" && (
          <div className="col">
            {billingCard}
            {billingDetailsCard}
          </div>
        )}
        {tab === "activity" && activityCard}
        {tab === "notes" && notesCard}
      </EsTabPanel>

      {noteOpen && (
        <EsDialog
          title="Añadir nota interna"
          onClose={() => setNoteOpen(false)}
          footer={
            <>
              <button
                className="es-btn es-btn--ghost"
                type="button"
                onClick={() => setNoteOpen(false)}
              >
                Cancelar
              </button>
              <button
                className="es-btn es-btn--primary"
                type="button"
                aria-disabled={saving ? true : undefined}
                onClick={() => {
                  // aria-disabled (no disabled): el botón conserva el foco mientras guarda.
                  if (!saving) void saveNote();
                }}
              >
                Guardar nota
              </button>
            </>
          }
        >
          <div className="es-field">
            <label className="es-label" htmlFor="nota-texto">
              Nota
            </label>
            <textarea
              className={`es-input${noteError ? " es-input--error" : ""}`}
              id="nota-texto"
              ref={noteRef}
              rows={4}
              style={{ height: "auto", padding: "8px 12px", resize: "vertical" }}
              value={noteText}
              aria-invalid={!!noteError}
              aria-describedby="nota-hint"
              onChange={(e) => {
                setNoteText(e.target.value);
                setNoteError("");
              }}
            />
            {noteError ? (
              <span className="es-hint es-hint--error" id="nota-hint" role="alert">
                <EsIcon name="alert" size="sm" />
                {noteError}
              </span>
            ) : (
              <span className="es-hint" id="nota-hint">
                Solo la ve el equipo de Estiba.
              </span>
            )}
          </div>
        </EsDialog>
      )}

      {confirm && (
        <EsDialog
          title="Dar de baja la organización"
          describedBy="baja-desc"
          onClose={() => setConfirm(null)}
          footer={
            <>
              <button
                className="es-btn es-btn--ghost"
                type="button"
                onClick={() => setConfirm(null)}
              >
                Cancelar
              </button>
              <button
                className="es-btn es-btn--danger"
                type="button"
                onClick={confirmAction}
              >
                Dar de baja
              </button>
            </>
          }
        >
          <div
            id="baja-desc"
            style={{ display: "flex", flexDirection: "column", gap: 12 }}
          >
            <p style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
              {`${org.name} pasará a baja y su equipo perderá el acceso a Estiba.`}
            </p>
            <div className="es-alert">
              <EsIcon name="info" />
              <div className="es-alert__body">
                <span className="es-alert__text">
                  {`Podrás revertir la baja durante ${state.accountPolicy.closeRecoveryDays} días. En ese plazo los datos siguen siendo exportables.`}
                </span>
              </div>
            </div>
          </div>
        </EsDialog>
      )}

      {manage === "plan" && (
        <ChangePlanDialog
          org={org}
          onClose={() => setManage(null)}
          onChanged={(changed) => {
            setManage(null);
            setToast(`${changed.name} pasa al plan ${changed.plan}.`);
          }}
        />
      )}

      {manage === "owner" && (
        <ChangeOwnerDialog
          org={org}
          onClose={() => setManage(null)}
          onRequested={(requested) => {
            setManage(null);
            setToast(
              `Traspaso de ${requested.name} a ${requested.transfer?.to} registrado en Auditoría. ${requested.owner} recibirá un correo para confirmarlo; si no responde antes del ${requested.transfer?.deadline}, se aplicará.`,
            );
          }}
        />
      )}

      {manage === "cancelTransfer" && transfer && (
        <CancelTransferDialog
          org={org}
          onClose={() => setManage(null)}
          onCancelled={(cancelled) => {
            setManage(null);
            setToast(
              `Traspaso cancelado y registrado en Auditoría. ${cancelled.owner} sigue llevando la cuenta de ${cancelled.name}.`,
            );
          }}
        />
      )}

      {manage === "export" && (
        <ExportDataDialog
          org={org}
          onClose={() => setManage(null)}
          onRequested={(requested, email) => {
            setManage(null);
            setToast(
              `Exportación de ${requested.name} registrada en Auditoría. El envío a ${email} llegará con el backend; todavía no se ha enviado nada.`,
            );
          }}
        />
      )}

      {manage === "billing" && (
        <BillingDetailsDialog
          org={org}
          onClose={() => setManage(null)}
          onSaved={(saved) => {
            setManage(null);
            setToast(
              `Datos de facturación de ${saved.name} guardados y registrados en Auditoría.`,
            );
          }}
        />
      )}

      {manage === "suspend" && (
        <SuspendDialog
          org={org}
          onClose={() => setManage(null)}
          onSuspended={(suspended) => {
            setManage(null);
            setToast(`${suspended.name} queda suspendida y registrada en Auditoría.`);
          }}
        />
      )}

      <EsToast message={toast} nonce={toastN} icon="check" onClose={() => setToast("")} />
      <EsNotice notice={notice} onClose={() => setNotice("")} />
    </main>
  );
}
