import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import {
  PersonFieldError,
  personLabel,
  unsentNotice,
  validatePersonAction,
} from "../consumers/personActions";
import type { PersonErrors } from "../consumers/personActions";
import type { DirectoryPerson, PersonActionKind } from "../types";
import { EsDialog } from "./es";
import { initials } from "./helpers";
import { EsIcon } from "./icons";
import type { EsIconName } from "./icons";

interface Copy {
  title: string;
  confirm: string;
  icon?: EsIconName;
  danger?: boolean;
  failure: string;
  body: (person: DirectoryPerson) => string;
}

const sessionsLine = (n: number) =>
  n === 0
    ? ""
    : n === 1
      ? " Su sesión abierta se cerrará."
      : ` Sus ${n} sesiones abiertas se cerrarán.`;

const unsent = `Queda registrado en Auditoría. ${unsentNotice}`;

const PERSON_ACTION_COPY: Record<PersonActionKind, Copy> = {
  "reset-mfa": {
    title: "Restablecer la verificación en dos pasos",
    confirm: "Restablecer la verificación",
    failure: "No se ha restablecido",
    body: (p) =>
      `Tendrá que configurarla de nuevo la próxima vez que entre.${sessionsLine(p.openSessions)}`,
  },
  "close-sessions": {
    title: "Cerrar sesiones abiertas",
    confirm: "Cerrar sesiones",
    failure: "No se han cerrado",
    body: (p) =>
      `Tendrá que volver a entrar en Estiba.${sessionsLine(p.openSessions)}`,
  },
  "password-link": {
    title: "Enviar enlace de contraseña",
    confirm: "Registrar el enlace",
    failure: "No se ha registrado",
    body: () => `Para que elija una contraseña nueva. ${unsent}`,
  },
  "resend-invite": {
    title: "Reenviar invitación",
    confirm: "Registrar el reenvío",
    failure: "No se ha registrado",
    body: () => `Para que pueda aceptar la invitación. ${unsent}`,
  },
  block: {
    title: "Bloquear acceso",
    confirm: "Bloquear acceso",
    icon: "ban",
    danger: true,
    failure: "No se ha bloqueado",
    body: (p) =>
      `No podrá entrar en Estiba en ninguna de sus organizaciones hasta que se desbloquee.${sessionsLine(p.openSessions)}`,
  },
  unblock: {
    title: "Desbloquear acceso",
    confirm: "Desbloquear",
    failure: "No se ha desbloqueado",
    body: () => "Se levantará el bloqueo de su acceso. No cambia nada más de su cuenta.",
  },
};

const listOrgs = (names: string[]) => new Intl.ListFormat("es").format(names);

export function PersonActionDialog({
  person,
  kind,
  onClose,
  onDone,
}: {
  person: DirectoryPerson;
  kind: PersonActionKind;
  onClose: () => void;
  onDone: (message: string) => void;
}) {
  const { currentStaff } = useBackoffice();
  const copy = PERSON_ACTION_COPY[kind];
  const [reason, setReason] = useState("");
  /* El motivo de la solicitud se muestra como ayuda: el empleado escribe el suyo. */
  const requestReason = kind === "reset-mfa" ? person.resetReason : undefined;
  const [typed, setTyped] = useState("");
  const [errors, setErrors] = useState<PersonErrors>({});
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);
  const focusPending = useRef<"reason" | "email" | "">("");

  useEffect(() => {
    if (!focusPending.current) return;
    document
      .getElementById(focusPending.current === "reason" ? "pa-reason" : "pa-email")
      ?.focus();
    focusPending.current = "";
  }, [errors]);

  const needsEmail = kind === "block";
  const found = validatePersonAction(person, kind, reason, typed);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || found.email) return;
    setFailure("");
    if (found.reason) {
      focusPending.current = "reason";
      return setErrors(found);
    }
    setSaving(true);
    try {
      onDone(await backofficeConsumer.runPersonAction(person.id, kind, reason, typed));
    } catch (error) {
      setSaving(false);
      if (error instanceof PersonFieldError) {
        focusPending.current = error.field;
        setErrors(error.errors);
      } else setFailure(error instanceof Error ? error.message : "Inténtalo de nuevo.");
    }
  };

  const label = personLabel(person);

  return (
    <EsDialog
      title={copy.title}
      describedBy="pa-desc"
      onClose={() => {
        if (!saving) onClose();
      }}
      footer={
        <>
          <button className="es-btn es-btn--ghost" type="button" disabled={saving} onClick={onClose}>
            Cancelar
          </button>
          <button
            className={`es-btn ${copy.danger ? "es-btn--danger" : "es-btn--primary"}`}
            type="submit"
            form="pa-form"
            disabled={saving || Boolean(found.email)}
          >
            {copy.icon && <EsIcon name={copy.icon} />}
            {copy.confirm}
          </button>
        </>
      }
    >
      <form id="pa-form" className="ao-form" noValidate onSubmit={submit}>
        <p id="pa-desc" style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
          {copy.body(person)}
        </p>
        <div className="es-dialog__context">
          <span className="es-avatar es-avatar--sm" aria-hidden="true">
            {person.name ? initials(person.name) : <EsIcon name="mail" size="sm" />}
          </span>
          <strong>{label}</strong>
          {person.name && (
            <span style={{ color: "var(--ink-tertiary)", overflowWrap: "anywhere" }}>
              {person.email}
            </span>
          )}
        </div>

        {failure && (
          <div className="es-alert es-alert--danger" role="alert">
            <EsIcon name="alert" />
            <div className="es-alert__body">
              <span className="es-alert__title">{copy.failure}</span>
              <span className="es-alert__text">{failure}</span>
            </div>
          </div>
        )}

        <div className="es-field">
          <label className="es-label" htmlFor="pa-reason">
            Motivo <span className="es-label__opt">(obligatorio)</span>
          </label>
          <textarea
            className={`es-input${errors.reason ? " es-input--error" : ""}`}
            id="pa-reason"
            rows={3}
            style={{ height: "auto", padding: "8px 12px", resize: "vertical" }}
            value={reason}
            aria-required="true"
            aria-invalid={Boolean(errors.reason)}
            aria-describedby={
              requestReason ? "pa-reason-request pa-reason-hint" : "pa-reason-hint"
            }
            onChange={(e) => {
              setReason(e.target.value);
              setErrors({});
            }}
          />
          {requestReason && (
            <span className="es-hint" id="pa-reason-request">
              Motivo de la solicitud: {requestReason}
            </span>
          )}
          {errors.reason ? (
            <span className="es-hint es-hint--error" id="pa-reason-hint">
              <EsIcon name="alert" size="sm" />
              {errors.reason}
            </span>
          ) : (
            <span className="es-hint" id="pa-reason-hint">
              Queda en Auditoría y en el registro de actividad de{" "}
              {listOrgs(person.orgs.map((o) => o.name))}. Figurará a nombre de{" "}
              {currentStaff.name}, del equipo de Estiba.
            </span>
          )}
        </div>

        {needsEmail && (
          <div className="es-field">
            <label className="es-label" htmlFor="pa-email">
              Escribe el correo de la persona
            </label>
            <input
              className={`es-input${errors.email ? " es-input--error" : ""}`}
              id="pa-email"
              type="text"
              inputMode="email"
              autoComplete="off"
              spellCheck={false}
              value={typed}
              placeholder={person.email}
              aria-invalid={Boolean(errors.email)}
              aria-describedby="pa-email-hint"
              onChange={(e) => {
                setTyped(e.target.value);
                setErrors({});
              }}
            />
            {errors.email ? (
              <span className="es-hint es-hint--error" id="pa-email-hint">
                <EsIcon name="alert" size="sm" />
                {errors.email}
              </span>
            ) : (
              <span className="es-hint" id="pa-email-hint">
                Con el correo escrito se activa el botón Bloquear acceso.
              </span>
            )}
          </div>
        )}
      </form>
    </EsDialog>
  );
}
