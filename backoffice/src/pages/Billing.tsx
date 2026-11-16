import { useEffect, useId, useRef, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { InvoiceBillingDialog } from "../components/InvoiceBillingDialog";
import { EsIcon } from "../components/icons";
import { EsNotice, EsStatMore, EsTabs, EsToast, ExportAction } from "../components/es";
import { eur, usePopover } from "../components/helpers";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import { filterInvoices } from "../consumers/filters";
import type { BillingTab as Tab } from "../consumers/filters";
import { invoicePill, isFailing } from "../consumers/status";
import type { InvoiceRecord } from "../types";
import "./Billing.css";

const tabLabels: Record<Tab, string> = {
  failed: "Cobros fallidos",
  pending: "Pendientes",
  paid: "Pagadas",
  all: "Todas",
};

const MENU_WIDTH = 240;
const MENU_HEIGHT = 124;
const MENU_GAP = 8;

function MoreMenu({
  invoice,
  onNotice,
  onViewBilling,
}: {
  invoice: InvoiceRecord;
  onNotice: (message: string) => void;
  onViewBilling: (invoice: InvoiceRecord) => void;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const { open, setOpen, ref } = usePopover({ triggerRef: trigger });
  const menuId = useId();
  const [pos, setPos] = useState<{
    top?: number;
    bottom?: number;
    right: number;
    maxHeight?: number;
  }>({
    right: 0,
  });

  useEffect(() => {
    if (!open) return;
    // El scroll interno del propio menú (si se desborda) no debe cerrarlo.
    const close = (e?: Event) => {
      if (e && e.target instanceof Node && ref.current?.contains(e.target)) return;
      setOpen(false);
    };
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [open, setOpen, ref]);
  return (
    <div className="bo-popover" ref={ref}>
      <button
        ref={trigger}
        className="es-btn es-btn--ghost es-btn--sm es-btn--icon"
        type="button"
        aria-label={`Más acciones para ${invoice.code}`}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={(e) => {
          const rect = e.currentTarget.getBoundingClientRect();
          const right = Math.min(
            Math.max(window.innerWidth - rect.right, MENU_GAP),
            Math.max(window.innerWidth - MENU_WIDTH - MENU_GAP, MENU_GAP),
          );
          // Si no cabe debajo, se abre hacia arriba; en ambos casos el alto se
          // limita al espacio disponible y el menú desborda con scroll propio.
          const below = window.innerHeight - rect.bottom - 4 - MENU_GAP;
          const above = rect.top - 4 - MENU_GAP;
          setPos(
            rect.bottom + 4 + MENU_HEIGHT > window.innerHeight && above > below
              ? { bottom: window.innerHeight - rect.top + 4, right, maxHeight: above }
              : { top: rect.bottom + 4, right, maxHeight: Math.max(below, MENU_GAP) },
          );
          setOpen(!open);
        }}
      >
        <EsIcon name="more" />
      </button>
      {open && (
        <div
          className="es-menu"
          id={menuId}
          role="group"
          aria-label={`Acciones de ${invoice.code}`}
          style={{
            position: "fixed",
            top: pos.top,
            bottom: pos.bottom,
            right: pos.right,
            maxWidth: `calc(100vw - ${2 * MENU_GAP}px)`,
            maxHeight: pos.maxHeight,
            overflowY: "auto",
            // Por encima de la barra superior sticky (.shell-top, z-index 30).
            zIndex: 41,
          }}
        >
          <button
            className="es-menu__item"
            type="button"
            onClick={() => {
              trigger.current?.focus();
              setOpen(false);
              onNotice(
                `Enviar un recordatorio de pago de ${invoice.code} a ${invoice.org} necesita la conexión con el servicio de correo. Todavía no está disponible.`,
              );
            }}
          >
            <EsIcon name="mail" />
            <span className="es-menu__main">Enviar recordatorio de pago</span>
          </button>
          <button
            className="es-menu__item"
            type="button"
            onClick={() => {
              trigger.current?.focus();
              setOpen(false);
              onViewBilling(invoice);
            }}
          >
            <EsIcon name="billing" />
            <span className="es-menu__main">Ver datos de facturación</span>
          </button>
          <Link
            className="es-menu__item"
            to={`/organizations/${invoice.orgId}`}
          >
            <EsIcon name="organization" />
            <span className="es-menu__main">Ver organización</span>
          </Link>
        </div>
      )}
    </div>
  );
}

export function Billing() {
  const { invoices, organizations, billingTotals, billingPolicy } = useBackoffice();
  const [params, setParams] = useSearchParams();
  const [asc, setAsc] = useState(true);
  // Anuncio del orden: solo se rellena tras activar el botón de ordenar.
  const [sortNotice, setSortNotice] = useState("");
  const [toast, setToastState] = useState<{ text: string; ok: boolean; n: number }>({
    text: "",
    ok: true,
    n: 0,
  });
  // Cada aviso lleva un contador para que un texto repetido se vuelva a anunciar.
  const setToast = (t: { text: string; ok: boolean }) =>
    setToastState((prev) => ({ ...t, n: prev.n + 1 }));
  const [notice, setNotice] = useState("");
  const [viewing, setViewing] = useState<InvoiceRecord | null>(null);
  const orgParam = params.get("organization") ?? "";
  const rawTab = params.get("tab") ?? "";
  const tab: Tab = Object.hasOwn(tabLabels, rawTab) ? (rawTab as Tab) : "failed";

  const failing = invoices.filter(isFailing);
  const retrying = failing.filter((i) => i.status === "Reintentando").length;
  const owed = failing.reduce((sum, i) => sum + i.amount, 0);
  const exhaustedCount = failing.length - retrying;
  const numberWords = ["ningún", "un", "dos", "tres", "cuatro", "cinco"];
  const retryDays = billingPolicy.retryDays;
  const days = `${retryDays.slice(0, -1).join(", ")} y ${retryDays[retryDays.length - 1]}`;
  const orgName =
    organizations.find((o) => o.id === orgParam)?.name ??
    invoices.find((i) => i.orgId === orgParam)?.org ??
    orgParam;

  const rows = filterInvoices(invoices, tab, orgParam, asc);

  const retry = (invoice: InvoiceRecord) => {
    backofficeConsumer
      .retryInvoice(invoice.code)
      .then(() =>
        setToast({
          text: `Reintentando el cobro de ${invoice.code}. Si vuelve a fallar, lo verás en Inicio.`,
          ok: true,
        }),
      )
      .catch((err) =>
        setToast({
          text:
            err instanceof Error
              ? err.message
              : "No se pudo reintentar el cobro.",
          ok: false,
        }),
      );
  };

  const tabTo = (key: Tab) => {
    const next = new URLSearchParams(params);
    if (key === "failed") next.delete("tab");
    else next.set("tab", key);
    const qs = next.toString();
    return qs ? `?${qs}` : "?";
  };

  const titleRef = useRef<HTMLHeadingElement>(null);
  const [orgNotice, setOrgNotice] = useState("");

  const clearOrg = () => {
    const next = new URLSearchParams(params);
    next.delete("organization");
    setParams(next);
    // El chip se desmonta: el foco pasa al título y se anuncia el resultado.
    titleRef.current?.focus({ preventScroll: true });
    const n = filterInvoices(invoices, tab, "", asc).length;
    setOrgNotice(
      `Filtro de organización quitado, ${n} ${n === 1 ? "factura" : "facturas"}`,
    );
  };

  const setTab = (key: Tab) => {
    const next = new URLSearchParams(params);
    if (key === "failed") next.delete("tab");
    else next.set("tab", key);
    setParams(next, { replace: true });
  };

  const failedView = tab === "failed";

  return (
    <main id="main" tabIndex={-1} className="bo-main page-billing">
      <div className="es-page-head">
        <div>
          <h1 className="es-page-title" ref={titleRef} tabIndex={-1}>Facturas y cobros</h1>
          <p className="es-page-sub">
            <span>Lo que no se ha podido cobrar y lo que falta por cobrar</span>
          </p>
        </div>
        <div className="es-toolbar">
          <ExportAction
            filename="facturas-y-cobros.csv"
            title="Facturas y cobros"
            filters={[
              tabLabels[tab],
              orgParam ? `Organización: ${orgName}` : "",
            ]}
            rows={() => [
              [
                "Factura",
                "Emitida",
                "Organización",
                "Importe",
                "Motivo del fallo",
                "Intentos",
                "Próximo intento",
                "Estado",
              ],
              ...rows.map((i) => [
                i.code,
                i.date,
                i.org,
                eur(i.amount),
                i.reason,
                i.attempts ? `${i.attempts} de ${billingPolicy.maxAttempts}` : "",
                i.next,
                i.status,
              ]),
            ]}
          />
        </div>
      </div>

      <section className="kpis" aria-label="Resumen de cobros">
        <Link className="es-stat" to={tabTo("failed")}>
          <span className="es-stat__label">Cobros fallidos</span>
          <span className="es-stat__value">{failing.length}</span>
          <span className="es-stat__meta es-stat__meta--warning">
            <EsIcon name="retry" size="sm" />
            {retrying} se reintentan esta semana
          </span>
          <EsStatMore />
        </Link>
        <Link className="es-stat" to={tabTo("pending")}>
          <span className="es-stat__label">Pendiente de cobro</span>
          <span className="es-stat__value">
            {eur(owed).replace(" €", "")}
            <span className="es-stat__unit">€</span>
          </span>
          <span className="es-stat__meta">
            En esas {failing.length} facturas, IVA incluido
          </span>
          <EsStatMore />
        </Link>
        <Link className="es-stat" to={tabTo("paid")}>
          <span className="es-stat__label">Recuperado en {billingTotals.recoveredPeriod}</span>
          <span className="es-stat__value">
            {eur(billingTotals.recovered).replace(" €", "")}
            <span className="es-stat__unit">€</span>
          </span>
          <span className="es-stat__meta es-stat__meta--success">
            <EsIcon name="check" size="sm" />
            {billingTotals.recoveredCount} cobros al reintentar
          </span>
          <EsStatMore />
        </Link>
      </section>

      <EsTabs<Tab>
        label="Facturas por estado"
        variant="filter"
        active={tab}
        onChange={setTab}
        tabs={[
          { key: "failed", label: tabLabels.failed, count: failing.length },
          { key: "pending", label: tabLabels.pending, count: billingTotals.pending },
          { key: "paid", label: tabLabels.paid },
          { key: "all", label: tabLabels.all },
        ]}
      />

      <span className="es-sr-only" role="status" aria-live="polite">
        {orgNotice}
      </span>
      <span className="es-sr-only" role="status" aria-live="polite">
        {sortNotice}
      </span>
      {orgParam && (
        <div className="es-toolbar">
          <button
            className="es-chip is-active"
            type="button"
            aria-label={`Organización ${orgName}, quitar filtro`}
            onClick={clearOrg}
          >
            Organización
            <span className="es-chip__value">{orgName}</span>
            <EsIcon name="close" size="sm" />
          </button>
        </div>
      )}

      <p
        className="body-sm"
        style={{
          display: "flex",
          alignItems: "center",
          gap: 6,
          margin: 0,
          color: "var(--ink-secondary)",
        }}
      >
        <EsIcon
          name="info"
          size="sm"
          style={{ color: "var(--ink-tertiary)" }}
        />
        <span>
          El cobro se reintenta a los {days} días de emitir la factura.{" "}
          <Link to="/settings">Cambiar en Ajustes de la plataforma</Link>
        </span>
      </p>

      <div className="es-table-wrap" style={{ overflowX: "auto" }}>
        {/* Sin filas no se pinta la tabla (como Organizaciones): solo el estado vacío. */}
        {rows.length > 0 && (
        <table
          className="es-table"
          style={{ minWidth: failedView ? 1060 : 760 }}
        >
          <caption className="es-sr-only">
            Facturas: {tabLabels[tab].toLowerCase()}
          </caption>
          <thead>
            <tr>
              <th scope="col">Factura</th>
              <th scope="col">Organización</th>
              <th scope="col" className="es-num">
                Importe
              </th>
              {failedView && (
                <>
                  <th scope="col">Motivo del fallo</th>
                  <th scope="col">Intentos</th>
                  <th scope="col" aria-sort={asc ? "ascending" : "descending"}>
                    <button
                      className="es-th-sort"
                      type="button"
                      onClick={() => {
                        setAsc(!asc);
                        setSortNotice(
                          asc
                            ? "Ordenadas por próximo intento, de más reciente a más antiguo"
                            : "Ordenadas por próximo intento, de más antiguo a más reciente",
                        );
                      }}
                    >
                      Próximo intento
                      <EsIcon name={asc ? "arrow-up" : "arrow-down"} />
                    </button>
                  </th>
                </>
              )}
              <th scope="col">Estado</th>
              <th
                scope="col"
                className="es-table__actions"
                style={{ width: 200 }}
              >
                <span className="es-sr-only">Acciones</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((f) => {
              const retrying = f.status === "Reintentando";
              const exhausted = f.status === "Fallida";
              return (
                <tr key={f.code}>
                  <td style={{ height: 60 }}>
                    <div className="es-cell-title">
                      <span
                        className="es-code"
                        style={{ alignSelf: "flex-start" }}
                      >
                        {f.code}
                      </span>
                      <span className="es-cell-title__sub">
                        Emitida el {f.date}
                      </span>
                    </div>
                  </td>
                  <td>
                    <div className="es-cell-title" style={{ maxWidth: 220 }}>
                      <Link
                        className="es-row-link es-cell-title__main"
                        to={`/organizations/${f.orgId}`}
                        style={{ display: "block", textDecoration: "none" }}
                      >
                        {f.org}
                      </Link>
                      <span className="es-cell-title__sub">{f.orgNote}</span>
                    </div>
                  </td>
                  <td
                    className="es-num"
                    style={{ fontWeight: 600, whiteSpace: "nowrap" }}
                  >
                    {eur(f.amount)}
                  </td>
                  {failedView && (
                    <>
                      <td>
                        <div className="es-cell-title">
                          <span className="body-sm">{f.reason}</span>
                          {f.note && (
                            <span className="es-cell-title__sub">{f.note}</span>
                          )}
                        </div>
                      </td>
                      <td>
                        <span
                          className="body-sm es-num"
                          style={{ whiteSpace: "nowrap" }}
                        >
                          {f.attempts} de {billingPolicy.maxAttempts}
                        </span>
                      </td>
                      <td>
                        <span
                          className={
                            retrying ? "body-sm" : "body-sm es-hint--error"
                          }
                          style={{ whiteSpace: "nowrap" }}
                        >
                          {retrying ? f.next : "Sin más intentos"}
                        </span>
                      </td>
                    </>
                  )}
                  <td>
                    <span className={invoicePill[f.status]}>{f.status}</span>
                  </td>
                  <td className="es-table__actions" style={{ width: 200 }}>
                    <div
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "flex-end",
                        gap: 4,
                      }}
                    >
                      {retrying && (
                        <button
                          className="es-btn es-btn--sm"
                          type="button"
                          onClick={() => retry(f)}
                        >
                          <EsIcon name="retry" />
                          Reintentar ahora
                          <span className="es-sr-only"> el cobro de {f.code}</span>
                        </button>
                      )}
                      {(exhausted || !failedView) && (
                        <Link
                          className="es-btn es-btn--sm"
                          to={`/organizations/${f.orgId}`}
                        >
                          Ver organización
                          <span className="es-sr-only"> {f.org}</span>
                        </Link>
                      )}
                      <MoreMenu invoice={f} onNotice={setNotice} onViewBilling={setViewing} />
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        )}
        {!rows.length && (
          <div className="es-empty">
            <span className="es-empty__icon">
              <EsIcon name="billing" />
            </span>
            <span className="es-empty__title">Sin facturas en esta vista</span>
            <span className="es-empty__text">
              {orgParam
                ? "Esta organización no tiene facturas en este estado."
                : "No hay facturas en este estado."}
            </span>
          </div>
        )}
      </div>

      <div style={{ color: "var(--ink-tertiary)", fontSize: 13 }}>
        {failedView && exhaustedCount > 0
          ? `Importes con IVA. ${exhaustedCount === 1 ? "El cobro sin más intentos solo se resuelve" : `Los ${numberWords[exhaustedCount] ?? exhaustedCount} cobros sin más intentos solo se resuelven`} con un pago por transferencia o una tarjeta nueva.`
          : "Importes con IVA."}
      </div>

      <EsToast
        message={toast.text}
        nonce={toast.n}
        icon={toast.ok ? "retry" : "warning"}
        onClose={() => setToast({ text: "", ok: true })}
      />
      {viewing && (
        <InvoiceBillingDialog invoice={viewing} onClose={() => setViewing(null)} />
      )}
      <EsNotice notice={notice} onClose={() => setNotice("")} />
    </main>
  );
}
