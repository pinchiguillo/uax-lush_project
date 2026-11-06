import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode } from "react";
import { normalizeSearch } from "../consumers/filters";
import { downloadCsv, initials, usePopover } from "./helpers";
import { EsIcon } from "./icons";
import type { EsIconName } from "./icons";

const focusable =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function EsDialog({
  title,
  onClose,
  children,
  footer,
  describedBy,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  describedBy?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  });
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    ref.current?.querySelector<HTMLElement>(focusable)?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onCloseRef.current();
      if (e.key !== "Tab" || !ref.current) return;
      const items = [...ref.current.querySelectorAll<HTMLElement>(focusable)];
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.body.style.overflow = overflow;
      previous?.focus();
    };
  }, []);
  return (
    <div className="es-scrim ec-scrim">
      <div
        ref={ref}
        className="es-dialog ec-dialog"
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={describedBy}
      >
        <div className="es-dialog__head">
          <h2 className="es-dialog__title" id={titleId}>
            {title}
          </h2>
          <button
            className="es-btn es-btn--ghost es-btn--sm es-btn--icon"
            type="button"
            aria-label="Cerrar"
            onClick={onClose}
          >
            <EsIcon name="close" />
          </button>
        </div>
        <div className="es-dialog__body">{children}</div>
        {footer && <div className="es-dialog__foot">{footer}</div>}
      </div>
    </div>
  );
}

export function EsOrgContext({ name, id }: { name: string; id: string }) {
  return (
    <div className="es-dialog__context">
      <span className="es-avatar es-avatar--org es-avatar--sm" aria-hidden="true">
        {initials(name)}
      </span>
      <strong>{name}</strong>
      <span className="es-code es-code--plain">{id}</span>
    </div>
  );
}

export function EsEmpty({
  icon,
  title,
  text,
  children,
}: {
  icon: EsIconName;
  title: string;
  text?: string;
  children?: ReactNode;
}) {
  return (
    <div className="es-empty">
      <span className="es-empty__icon">
        <EsIcon name={icon} />
      </span>
      <span className="es-empty__title">{title}</span>
      {text && <p className="es-empty__text body-sm">{text}</p>}
      {children}
    </div>
  );
}

export function EsNotice({
  notice,
  title = "Acción pendiente de conexión",
  onClose,
}: {
  notice: string;
  title?: string;
  onClose: () => void;
}) {
  if (!notice) return null;
  return (
    <EsDialog
      title={title}
      onClose={onClose}
      footer={
        <button
          className="es-btn es-btn--primary"
          type="button"
          onClick={onClose}
        >
          Entendido
        </button>
      }
    >
      <p style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>{notice}</p>
    </EsDialog>
  );
}

export function EsToast({
  message,
  icon = "retry",
  onClose,
}: {
  message: string;
  icon?: EsIconName;
  onClose: () => void;
}) {
  if (!message) return null;
  return (
    <div className="bo-toast">
      <div className="es-toast" role="status">
        <EsIcon name={icon} style={{ color: "var(--primary)" }} />
        <span className="es-toast__text">{message}</span>
        <button
          className="es-btn es-btn--ghost es-btn--sm es-btn--icon"
          type="button"
          aria-label="Cerrar aviso"
          onClick={onClose}
        >
          <EsIcon name="close" />
        </button>
      </div>
    </div>
  );
}

export function EsTabs<T extends string>({
  label,
  tabs,
  active,
  onChange,
}: {
  label: string;
  tabs: { key: T; label: string; count?: number }[];
  active: T;
  onChange: (key: T) => void;
}) {
  return (
    <div className="es-tabs" role="tablist" aria-label={label}>
      {tabs.map((tab) => (
        <button
          key={tab.key}
          className={`es-tab ${tab.key === active ? "is-active" : ""}`.trim()}
          role="tab"
          aria-selected={tab.key === active}
          type="button"
          onClick={() => onChange(tab.key)}
        >
          {tab.label}
          {tab.count !== undefined && (
            <span className="es-count">{tab.count}</span>
          )}
        </button>
      ))}
    </div>
  );
}

export function FilterChip({
  label,
  value,
  options,
  onChange,
  searchable,
}: {
  label: string;
  value: string;
  options: string[];
  onChange: (value: string) => void;
  searchable?: { placeholder: string; empty: string };
}) {
  const { open, setOpen, ref } = usePopover();
  const [query, setQuery] = useState("");
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (open) searchRef.current?.focus();
  }, [open]);
  const needle = normalizeSearch(query.trim());
  const shown =
    searchable && needle
      ? options.filter((option) => normalizeSearch(option).includes(needle))
      : options;
  return (
    <div className="bo-popover" ref={ref}>
      <button
        className={`es-chip ${value ? "is-active" : ""}`.trim()}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        onClick={() => {
          setQuery("");
          setOpen(!open);
        }}
      >
        <EsIcon name="plus" size="sm" />
        {label}
        {value && <span className="es-chip__value">{value}</span>}
      </button>
      {open && (
        <div className="es-menu bo-chip-menu" role="menu" aria-label={label}>
          {searchable && (
            <div className="es-input-group es-menu__search">
              <EsIcon name="search" />
              <input
                ref={searchRef}
                className="es-input es-input--sm"
                placeholder={searchable.placeholder}
                aria-label={searchable.placeholder}
                autoComplete="off"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
            </div>
          )}
          {searchable && !shown.length && (
            <div className="es-menu__label" role="status">
              {searchable.empty}
            </div>
          )}
          {shown.map((option) => (
            <button
              key={option}
              className="es-menu__item"
              role="menuitemradio"
              aria-checked={option === value}
              type="button"
              onClick={() => {
                onChange(option === value ? "" : option);
                setOpen(false);
              }}
            >
              <span className="es-menu__main">{option}</span>
              {option === value && (
                <EsIcon name="check" className="es-menu__check" />
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function ExportAction({
  filename,
  title,
  filters = [],
  rows,
}: {
  filename: string;
  title: string;
  filters?: string[];
  rows: () => string[][];
}) {
  const [open, setOpen] = useState(false);
  const active = filters.filter(Boolean);
  const facts: [string, ReactNode][] = open
    ? [
        ["Contenido", title],
        ["Registros a exportar", Math.max(0, rows().length - 1)],
        [
          "Filtros aplicados",
          active.length ? active.join(" · ") : "Todos los registros visibles",
        ],
        ["Formato", "CSV UTF-8 (separado por ;)"],
        ["Archivo", filename],
      ]
    : [];
  return (
    <>
      <button className="es-btn" type="button" onClick={() => setOpen(true)}>
        <EsIcon name="download" />
        Exportar
      </button>
      {open && (
        <EsDialog
          title="Confirmar exportación"
          onClose={() => setOpen(false)}
          footer={
            <>
              <button
                className="es-btn es-btn--ghost"
                type="button"
                onClick={() => setOpen(false)}
              >
                Cancelar
              </button>
              <button
                className="es-btn es-btn--primary"
                type="button"
                onClick={() => {
                  downloadCsv(filename, rows());
                  setOpen(false);
                }}
              >
                <EsIcon name="download" />
                Descargar CSV
              </button>
            </>
          }
        >
          <p style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
            Revisa el contenido y los filtros antes de generar el archivo.
          </p>
          <dl
            style={{
              display: "grid",
              gridTemplateColumns: "150px minmax(0, 1fr)",
              gap: "10px 12px",
              margin: 0,
              fontSize: 13,
              lineHeight: "18px",
            }}
          >
            {facts.map(([term, detail]) => (
              <div key={term} style={{ display: "contents" }}>
                <dt style={{ color: "var(--ink-tertiary)", fontWeight: 500 }}>
                  {term}
                </dt>
                <dd style={{ margin: 0 }}>{detail}</dd>
              </div>
            ))}
          </dl>
        </EsDialog>
      )}
    </>
  );
}

/* "Ver más" dentro de una tarjeta que ya es un enlace: es un span, nunca otro enlace. */
export function EsStatMore() {
  return <span className="bo-stat-more">Ver más</span>;
}
