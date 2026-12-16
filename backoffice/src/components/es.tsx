import { useEffect, useId, useRef, useState } from "react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, ReactNode } from "react";
import { normalizeSearch } from "../consumers/filters";
import { downloadCsv, initials, useDebouncedAnnouncement, usePopover } from "./helpers";
import { EsIcon } from "./icons";
import type { EsIconName } from "./icons";

const focusable =
  'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

// Pila de diálogos abiertos: solo el último atiende Escape.
const dialogStack: HTMLElement[] = [];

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
    // Foco inicial: [data-autofocus] > primer control del cuerpo > primer focusable (Cerrar).
    const dialog = ref.current;
    (
      dialog?.querySelector<HTMLElement>("[data-autofocus]") ??
      dialog?.querySelector<HTMLElement>(".es-dialog__body")?.querySelector<HTMLElement>(focusable) ??
      dialog?.querySelector<HTMLElement>(focusable)
    )?.focus();
    // Fondo inerte: marca como inert los hermanos de cada ancestro del diálogo
    // (salvo los avisos live, que deben anunciar lo que pase al cerrar) y
    // restaura solo los que puso este diálogo.
    const inerted: HTMLElement[] = [];
    for (let node = ref.current?.parentElement; node && node !== document.body; node = node.parentElement) {
      const parent = node.parentElement;
      if (!parent) break;
      for (const sibling of parent.children) {
        if (
          sibling === node ||
          !(sibling instanceof HTMLElement) ||
          sibling.inert ||
          sibling.matches('script, style, .bo-toast, [role="status"], [aria-live]')
        )
          continue;
        sibling.inert = true;
        inerted.push(sibling);
      }
    }
    const entry = ref.current;
    if (entry) dialogStack.push(entry);
    const onKey = (e: KeyboardEvent) => {
      // Solo el diálogo superior atiende Escape, y no si ya lo gestionó otro control.
      if (e.key === "Escape" && !e.defaultPrevented && dialogStack[dialogStack.length - 1] === entry)
        onCloseRef.current();
      if (e.key !== "Tab" || !ref.current) return;
      const items = [...ref.current.querySelectorAll<HTMLElement>(focusable)];
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      // Foco fuera del diálogo (p. ej. en body tras clicar el scrim): se recupera.
      if (!ref.current.contains(document.activeElement)) {
        e.preventDefault();
        (e.shiftKey ? last : first).focus();
      } else if (e.shiftKey && document.activeElement === first) {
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
      for (const el of inerted) el.inert = false;
      const i = entry ? dialogStack.indexOf(entry) : -1;
      if (i >= 0) dialogStack.splice(i, 1);
      // Si el disparador ya no está en el DOM, el foco va a <main> en lugar de caer en body.
      if (previous?.isConnected) previous.focus();
      else {
        const main = document.querySelector<HTMLElement>("main");
        if (main) {
          if (!main.hasAttribute("tabindex")) main.tabIndex = -1;
          main.focus({ preventScroll: true });
        }
      }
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

export function EsOrgContext({ name, code }: { name: string; code?: string }) {
  return (
    <div className="es-dialog__context">
      <span className="es-avatar es-avatar--org es-avatar--sm" aria-hidden="true">
        {initials(name)}
      </span>
      <strong>{name}</strong>
      {code && <span className="es-code es-code--plain">{code}</span>}
    </div>
  );
}

export function EsEmpty({
  icon,
  title,
  text,
  as: Title = "span",
  children,
}: {
  icon: EsIconName;
  title: string;
  text?: string;
  /** Encabezado solo cuando el vacío es toda la vista y no hay otro h1. */
  as?: "span" | "h1";
  children?: ReactNode;
}) {
  return (
    <div className="es-empty">
      <span className="es-empty__icon">
        <EsIcon name={icon} />
      </span>
      <Title className="es-empty__title">{title}</Title>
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
  const messageId = useId();
  if (!notice) return null;
  return (
    <EsDialog
      title={title}
      describedBy={messageId}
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
      <p id={messageId} style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
        {notice}
      </p>
    </EsDialog>
  );
}

export function EsToast({
  message,
  icon = "retry",
  onClose,
  nonce,
}: {
  message: string;
  icon?: EsIconName;
  onClose: () => void;
  /** Cambia en cada aviso: fuerza un nuevo anuncio y repintado aunque el texto se repita. */
  nonce?: number;
}) {
  // La región live está siempre montada (vacía) y solo cambia su texto, para que
  // los lectores de pantalla anuncien el mensaje; el toast visible queda fuera de
  // ella (texto aria-hidden) para no releer el botón de cerrar.
  return (
    <div className="bo-toast">
      <div className="es-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {message ? <span key={nonce}>{message}</span> : null}
      </div>
      {message ? (
        <div className="es-toast" key={nonce}>
          <EsIcon name={icon} style={{ color: "var(--primary)" }} />
          <span className="es-toast__text" aria-hidden="true">
            {message}
          </span>
          <button
            className="es-btn es-btn--ghost es-btn--sm es-btn--icon"
            type="button"
            aria-label="Cerrar aviso"
            onClick={onClose}
          >
            <EsIcon name="close" />
          </button>
        </div>
      ) : null}
    </div>
  );
}

/** Id del panel de EsTabs (variant "tabs"); lo usa EsTabPanel. */
const tabPanelId = (id: string) => `${id}-panel`;
const tabButtonId = (id: string, key: string) => `${id}-tab-${key}`;

/**
 * Pestañas. variant "tabs" (por defecto): patrón APG completo (flechas, Inicio/Fin,
 * roving tabindex); requiere `id` y envolver el contenido en EsTabPanel con el mismo id.
 * variant "filter": grupo de botones aria-pressed para filtrar una lista, con anuncio
 * del filtro activo en una región viva.
 */
export function EsTabs<T extends string>({
  label,
  tabs,
  active,
  onChange,
  variant = "tabs",
  id,
  announce = true,
}: {
  label: string;
  tabs: { key: T; label: string; count?: number }[];
  active: T;
  onChange: (key: T) => void;
  variant?: "tabs" | "filter";
  id?: string;
  /** Solo en variant="filter": anuncia el filtro activo. Pásalo a false si la página ya resume el resultado. */
  announce?: boolean;
}) {
  const listRef = useRef<HTMLDivElement>(null);
  const content = (tab: { label: string; count?: number }) => (
    <>
      {tab.label}
      {tab.count !== undefined && (
        <>
          {/* Espacio literal: el nombre accesible no depende del CSS (gap del flex) */}
          {" "}
          <span className="es-count">{tab.count}</span>
        </>
      )}
    </>
  );

  if (variant === "filter") {
    const current = tabs.find((t) => t.key === active);
    return (
      <div className="es-tabs" role="group" aria-label={label}>
        {tabs.map((tab) => (
          <button
            key={tab.key}
            className={`es-tab ${tab.key === active ? "is-active" : ""}`.trim()}
            aria-pressed={tab.key === active}
            type="button"
            onClick={() => onChange(tab.key)}
          >
            {content(tab)}
          </button>
        ))}
        {announce && (
          <span className="es-sr-only" role="status">
            {current
              ? `Filtro: ${current.label}${current.count !== undefined ? `, ${current.count}` : ""}`
              : ""}
          </span>
        )}
      </div>
    );
  }

  const onKeyDown = (e: ReactKeyboardEvent) => {
    const i = tabs.findIndex((t) => t.key === active);
    let next = -1;
    if (e.key === "ArrowRight") next = (i + 1) % tabs.length;
    else if (e.key === "ArrowLeft") next = (i - 1 + tabs.length) % tabs.length;
    else if (e.key === "Home") next = 0;
    else if (e.key === "End") next = tabs.length - 1;
    if (next < 0) return;
    e.preventDefault();
    onChange(tabs[next].key);
    listRef.current
      ?.querySelectorAll<HTMLButtonElement>('[role="tab"]')
      [next]?.focus();
  };

  return (
    <div
      className="es-tabs"
      role="tablist"
      aria-label={label}
      ref={listRef}
      onKeyDown={onKeyDown}
    >
      {tabs.map((tab) => (
        <button
          key={tab.key}
          id={id ? tabButtonId(id, tab.key) : undefined}
          className={`es-tab ${tab.key === active ? "is-active" : ""}`.trim()}
          role="tab"
          aria-selected={tab.key === active}
          aria-controls={id && tab.key === active ? tabPanelId(id) : undefined}
          tabIndex={tab.key === active ? 0 : -1}
          type="button"
          onClick={() => onChange(tab.key)}
        >
          {content(tab)}
        </button>
      ))}
    </div>
  );
}

/** Panel de la pestaña activa de un EsTabs con el mismo `id`. */
/**
 * Control segmentado de selección única: radios nativos dentro de role=radiogroup,
 * así se anuncia y se maneja con flechas igual en todas las pantallas.
 */
export function EsSegmented<T extends string | number>({
  name,
  options,
  value,
  onChange,
  labelledBy,
  label,
  describedBy,
  invalid,
  id,
  style,
}: {
  name: string;
  options: readonly { value: T; label: ReactNode }[];
  value: T;
  onChange: (value: T) => void;
  labelledBy?: string;
  label?: string;
  describedBy?: string;
  invalid?: boolean;
  id?: string;
  style?: CSSProperties;
}) {
  return (
    <div
      className="es-seg"
      id={id}
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-label={labelledBy ? undefined : label}
      aria-describedby={describedBy}
      aria-invalid={invalid || undefined}
      style={style}
    >
      {options.map((option) => (
        <label key={String(option.value)} className="es-seg__btn">
          <input
            className="es-sr-only"
            type="radio"
            name={name}
            value={String(option.value)}
            checked={option.value === value}
            onChange={() => onChange(option.value)}
          />
          {option.label}
        </label>
      ))}
    </div>
  );
}

export function EsTabPanel({
  id,
  active,
  children,
}: {
  id: string;
  active: string;
  children: ReactNode;
}) {
  return (
    <div
      id={tabPanelId(id)}
      role="tabpanel"
      aria-labelledby={tabButtonId(id, active)}
      tabIndex={0}
    >
      {children}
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
  const triggerRef = useRef<HTMLButtonElement>(null);
  const panelId = useId();
  const { open, setOpen, ref } = usePopover({ triggerRef });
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
  const resultCount = useDebouncedAnnouncement(
    shown.length
      ? `${shown.length} ${shown.length === 1 ? "resultado" : "resultados"}`
      : (searchable?.empty ?? ""),
  );
  return (
    <div className="bo-popover" ref={ref}>
      <button
        ref={triggerRef}
        className={`es-chip ${value ? "is-active" : ""}`.trim()}
        type="button"
        aria-expanded={open}
        aria-controls={open ? panelId : undefined}
        onClick={() => {
          setQuery("");
          setOpen(!open);
        }}
      >
        <EsIcon name="plus" size="sm" />
        {label}
        {value && (
          <>
            {/* Separador solo para lectores: el nombre sale "Plan: Pro" y no "Plan Pro" */}
            <span className="es-sr-only">: </span>
            <span className="es-chip__value">{value}</span>
          </>
        )}
      </button>
      {open && (
        <div
          id={panelId}
          className="es-menu bo-chip-menu"
          role="group"
          aria-label={label}
        >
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
          {searchable && (
            <>
              {/* Región live siempre montada: el cambio de texto se anuncia. */}
              <span className="es-sr-only" role="status">
                {resultCount}
              </span>
              {!shown.length && (
                <div className="es-menu__label" aria-hidden="true">
                  {searchable.empty}
                </div>
              )}
            </>
          )}
          {shown.map((option) => (
            <button
              key={option}
              className="es-menu__item"
              aria-pressed={option === value}
              type="button"
              onClick={() => {
                onChange(option === value ? "" : option);
                setOpen(false);
                triggerRef.current?.focus();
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
  const [done, setDone] = useState("");
  const introId = useId();
  // El aviso se borra pasados unos segundos; la región live sigue montada y vacía.
  useEffect(() => {
    if (!done) return;
    const t = window.setTimeout(() => setDone(""), 6000);
    return () => window.clearTimeout(t);
  }, [done]);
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
      <span className="es-sr-only" role="status" aria-live="polite" aria-atomic="true">
        {done}
      </span>
      {open && (
        <EsDialog
          title="Confirmar exportación"
          describedBy={introId}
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
                  setDone(`Archivo ${filename} descargado`);
                }}
              >
                <EsIcon name="download" />
                Descargar CSV
              </button>
            </>
          }
        >
          <p id={introId} style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
            Revisa el contenido y los filtros antes de generar el archivo.
          </p>
          <dl className="bo-dialog-dl">
            {facts.map(([term, detail]) => (
              <div key={term} style={{ display: "contents" }}>
                <dt>{term}</dt>
                <dd>{detail}</dd>
              </div>
            ))}
          </dl>
        </EsDialog>
      )}
    </>
  );
}

/* "Ver más" dentro de una tarjeta que ya es un enlace: es un span, nunca otro enlace.
   Es una pista visual redundante (aria-hidden) para no repetir "Ver más" en el nombre del enlace. */
export function EsStatMore() {
  return <span className="bo-stat-more" aria-hidden="true">Ver más</span>;
}
