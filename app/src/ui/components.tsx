import { useEffect, useId, useRef, useState } from "react";
import type { ReactNode, ButtonHTMLAttributes } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";

export function useDebouncedValue<T>(value: T, delayMs = 150): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => {
    // Sin retardo no hay nada que esperar: el valor se devuelve tal cual, sin un render más.
    if (delayMs <= 0) return;
    const timer = window.setTimeout(() => setDebounced(value), delayMs);
    return () => window.clearTimeout(timer);
  }, [value, delayMs]);
  return delayMs <= 0 ? value : debounced;
}
export function Button({
  children,
  icon,
  variant = "default",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  icon?: IconName;
  variant?: "default" | "primary" | "danger" | "ghost";
}) {
  return (
    <button
      {...props}
      className={`btn btn-${variant} ${props.className || ""}`}
    >
      {icon && <Icon name={icon} />} {children}
    </button>
  );
}
export function PageHeader({
  title,
  subtitle,
  children,
}: {
  title: string;
  subtitle?: string;
  children?: ReactNode;
}) {
  return (
    <header className="page-heading">
      <div>
        <h1>{title}</h1>
        {subtitle && <p className="muted mt-1">{subtitle}</p>}
      </div>
      <div className="flex flex-wrap gap-2">{children}</div>
    </header>
  );
}
export function Badge({
  children,
  tone = "neutral",
}: {
  children: ReactNode;
  tone?: "neutral" | "success" | "warning" | "danger" | "primary";
}) {
  return <span className={`badge badge-${tone}`}>{children}</span>;
}
export function WarehouseBadge({ code, colorIndex }: { code: string; colorIndex?: number }) {
  const n = colorIndex ? 1 + ((colorIndex - 1) % 4) : 0;
  return <span className={`warehouse ${n ? `wh-${n}` : ""}`}>{code}</span>;
}
export function Avatar({ name }: { name: string }) {
  return (
    <span className="avatar" aria-hidden="true">
      {name
        .split(" ")
        .slice(0, 2)
        .map((n) => n[0])
        .join("")}
    </span>
  );
}
export function Kpi({
  label,
  value,
  note,
  warning,
}: {
  label: string;
  value: string;
  note: string;
  warning?: boolean;
}) {
  return (
    <section className="kpi-card">
      <p className="font-semibold">{label}</p>
      <div className="kpi-value">{value}</div>
      <p className={warning ? "warning" : "muted"}>
        {warning && <Icon name="warning" size={14} />} {note}
      </p>
    </section>
  );
}
export function Panel({
  title,
  children,
  action,
}: {
  title: string;
  children: ReactNode;
  action?: ReactNode;
}) {
  return (
    <section className="panel">
      <div className="panel-heading">
        <h2>{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}
export function Empty({
  title = "No hay resultados",
  detail = "Prueba con otra búsqueda o cambia los filtros.",
}: {
  title?: string;
  detail?: string;
}) {
  return (
    <div className="empty">
      <Icon name="search" size={28} />
      <h2>{title}</h2>
      <p className="muted">{detail}</p>
    </div>
  );
}
export function SearchInput({
  value,
  onChange,
  placeholder = "Buscar…",
  autoFocus = false,
}: {
  value: string;
  onChange: (s: string) => void;
  placeholder?: string;
  autoFocus?: boolean;
}) {
  return (
    <label className="search-field">
      <Icon name="search" />
      <input
        autoFocus={autoFocus}
        data-initial-focus={autoFocus || undefined}
        aria-label={placeholder}
        placeholder={placeholder}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      />
    </label>
  );
}
export function Modal({
  title,
  children,
  onClose,
}: {
  title: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  useEffect(() => {
    const element = ref.current;
    element?.showModal();
    element?.querySelector<HTMLElement>('[data-initial-focus="true"]')?.focus();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      // Sin preventDefault el navegador cierra el diálogo aunque onClose lo ignore (operación en curso).
      onCancel={(e) => {
        e.preventDefault();
        onClose();
      }}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="panel-heading">
        <h2 id={titleId}>{title}</h2>
        <button className="icon-button" aria-label="Cerrar" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="p-6">{children}</div>
    </dialog>
  );
}
export function downloadCsv(name: string, rows: string[][]) {
  const safe = (s: string) =>
    '"' + (/^[=+@\-\t\r]/.test(s) ? "'" + s : s).replaceAll('"', '""') + '"';
  const url = URL.createObjectURL(
    new Blob(["\uFEFF" + rows.map((r) => r.map(safe).join(";")).join("\n")], {
      type: "text/csv;charset=utf-8",
    }),
  );
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function ExportButton({
  filename,
  title,
  filters = [],
  headers,
  rows,
  label = "Exportar",
  children,
  variant = "default",
  onExport,
}: {
  filename: string;
  title: string;
  filters?: string | string[];
  headers?: string[];
  rows: string[][] | (() => string[][]);
  label?: string;
  children?: ReactNode;
  variant?: "default" | "primary" | "danger" | "ghost";
  onExport?: () => void;
}) {
  const [open, setOpen] = useState(false);
  const resolvedRows = open
    ? typeof rows === "function"
      ? rows()
      : rows
    : typeof rows === "function"
      ? []
      : rows;
  const recordCount = headers
    ? resolvedRows.length
    : Math.max(0, resolvedRows.length - 1);
  const activeFilters = (
    typeof filters === "string"
      ? filters.split(" · ").map((f) => f.trim())
      : filters
  ).filter(Boolean);
  return (
    <>
      <Button icon="download" variant={variant} onClick={() => setOpen(true)}>
        {children ?? label}
      </Button>
      {open && (
        <Modal title="Confirmar exportación" onClose={() => setOpen(false)}>
          <p className="muted mb-4">
            Revisa el contenido y los filtros antes de generar el archivo.
          </p>
          <div className="panel p-4 mb-4">
            <div className="flex justify-between py-1.5 border-b border-line">
              <span className="muted">Contenido</span>
              <strong>{title}</strong>
            </div>
            <div className="flex justify-between py-1.5 border-b border-line">
              <span className="muted">Registros a exportar</span>
              <strong className="mono">{recordCount}</strong>
            </div>
            <div className="flex justify-between py-1.5 border-b border-line gap-4">
              <span className="muted">Filtros aplicados</span>
              <span className="text-right">
                {activeFilters.length
                  ? activeFilters.join(" · ")
                  : "Todos los registros visibles"}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-line">
              <span className="muted">Formato</span>
              <span>CSV UTF-8 (separado por ;)</span>
            </div>
            <div className="flex justify-between pt-1.5">
              <span className="muted">Archivo</span>
              <span className="mono">{filename}</span>
            </div>
          </div>
          <div className="flex justify-end gap-2">
            <Button onClick={() => setOpen(false)}>Cancelar</Button>
            <Button
              variant="primary"
              icon="download"
              onClick={() => {
                const data = typeof rows === "function" ? rows() : rows;
                downloadCsv(filename, headers ? [headers, ...data] : data);
                setOpen(false);
                onExport?.();
              }}
            >
              Descargar CSV
            </Button>
          </div>
        </Modal>
      )}
    </>
  );
}

export function Pagination({
  page,
  pageSize,
  total,
  onPageChange,
  label = "registros",
  rightNote,
}: {
  page: number;
  pageSize: number;
  total: number;
  onPageChange: (next: number) => void;
  label?: string;
  rightNote?: ReactNode;
}) {
  const totalPages = Math.max(1, Math.ceil(total / pageSize));
  const safePage = Math.min(Math.max(1, page), totalPages);
  const start = total === 0 ? 0 : (safePage - 1) * pageSize + 1;
  const end = Math.min(total, safePage * pageSize);
  return (
    <div className="table-footer">
      <span>
        Mostrando {start === end ? end : `${start}–${end}`} de {total} {label}
      </span>
      <div className="flex items-center gap-2">
        {rightNote && <span>{rightNote}</span>}
        {totalPages > 1 && (
          <div className="flex items-center gap-1.5">
            <Button
              disabled={safePage <= 1}
              onClick={() => onPageChange(safePage - 1)}
            >
              Anterior
            </Button>
            <span className="px-2 mono">
              {safePage} / {totalPages}
            </span>
            <Button
              disabled={safePage >= totalPages}
              onClick={() => onPageChange(safePage + 1)}
            >
              Siguiente
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
