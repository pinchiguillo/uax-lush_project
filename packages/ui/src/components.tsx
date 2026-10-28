import { useEffect, useRef } from "react";
import type { ReactNode, ButtonHTMLAttributes } from "react";
import { Icon } from "./icons";
import type { IconName } from "./icons";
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
export function WarehouseBadge({ code }: { code: string }) {
  const n = ["MAD", "BCN", "VLC", "SVQ"].indexOf(code.slice(0, 3)) + 1;
  return <span className={`warehouse wh-${n || 1}`}>{code}</span>;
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
}: {
  value: string;
  onChange: (s: string) => void;
  placeholder?: string;
}) {
  return (
    <label className="search-field">
      <Icon name="search" />
      <input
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
  useEffect(() => {
    const element = ref.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  return (
    <dialog
      ref={ref}
      onCancel={onClose}
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="panel-heading">
        <h2>{title}</h2>
        <button className="icon-button" aria-label="Cerrar" onClick={onClose}>
          <Icon name="close" />
        </button>
      </div>
      <div className="p-6">{children}</div>
    </dialog>
  );
}
export function DemoNotice() {
  return (
    <div className="demo-notice">
      Vista previa · Datos de ejemplo. Las operaciones no se envían al servidor.
    </div>
  );
}
export function downloadCsv(name: string, rows: string[][]) {
  const safe = (s: string) =>
    '"' + (/^[=+@-]/.test(s) ? "'" + s : s).replaceAll('"', '""') + '"';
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
