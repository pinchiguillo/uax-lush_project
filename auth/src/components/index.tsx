import { useId, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

export function Logo({ compact = false }: { compact?: boolean }) {
  return (
    <span className="brand">
      <svg width="28" height="28" viewBox="0 0 24 24" aria-hidden="true">
        <rect x="3" y="3" width="3.5" height="18" rx="1" fill="var(--primary, #2153d4)" />
        <rect x="3" y="3" width="18" height="3.5" rx="1" fill="var(--primary, #2153d4)" />
        <rect x="3" y="10.25" width="12.5" height="3.5" rx="1" fill="var(--primary, #2153d4)" />
        <rect x="3" y="17.5" width="18" height="3.5" rx="1" fill="var(--primary, #2153d4)" />
        <rect x="16.5" y="13.25" width="4.5" height="3.75" rx=".75" fill="var(--signal, #fec92f)" />
      </svg>
      {!compact && <span className="brand-name">Estiba</span>}
    </span>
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

export function WarehouseBadge({
  code,
  colorIndex,
}: {
  code: string;
  colorIndex?: number;
}) {
  const n = colorIndex ? 1 + ((colorIndex - 1) % 4) : 0;
  return <span className={`warehouse ${n ? `wh-${n}` : ""}`}>{code}</span>;
}

export function Button({
  children,
  variant = "default",
  className = "",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "default" | "primary" | "danger" | "ghost";
}) {
  return (
    <button {...props} className={`btn btn-${variant} ${className}`}>
      {children}
    </button>
  );
}

// El botón va fuera del <label> para no añadir su texto al nombre accesible del campo.
export function PasswordField({
  label,
  value,
  onChange,
  minLength,
  autoComplete,
}: {
  label: string;
  value: string;
  onChange: (value: string) => void;
  minLength: number;
  autoComplete: "current-password" | "new-password";
}) {
  const id = useId();
  const [visible, setVisible] = useState(false);
  return (
    <div className="form-field">
      <label htmlFor={id}>{label}</label>
      <div className="password-input-wrapper">
        <input
          id={id}
          type={visible ? "text" : "password"}
          required
          minLength={minLength}
          autoComplete={autoComplete}
          value={value}
          onChange={(e) => onChange(e.target.value)}
        />
        <button
          type="button"
          className="password-toggle"
          aria-label="Mostrar contraseña"
          aria-pressed={visible}
          aria-controls={id}
          onClick={() => setVisible((prev) => !prev)}
        >
          <Icon name={visible ? "eyeOff" : "eye"} />
        </button>
      </div>
    </div>
  );
}

export function Icon({
  name,
  size = 18,
}: {
  name: "arrow" | "eye" | "eyeOff";
  size?: number;
}) {
  if (name === "arrow") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M5 12h14" />
        <path d="m12 5 7 7-7 7" />
      </svg>
    );
  }
  if (name === "eye") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 .696 10.75 10.75 0 0 1-19.876 0" />
        <circle cx="12" cy="12" r="3" />
      </svg>
    );
  }
  if (name === "eyeOff") {
    return (
      <svg
        width={size}
        height={size}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49" />
        <path d="M14.084 14.158a3 3 0 0 1-4.242-4.242" />
        <path d="M17.479 17.499A10.75 10.75 0 0 1 2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.417-5.01" />
        <line x1="2" x2="22" y1="2" y2="22" />
      </svg>
    );
  }
  return null;
}
