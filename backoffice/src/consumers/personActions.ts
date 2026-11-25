import { reasonRequiredMessage } from "./organizationForm";
import type {
  DirectoryPerson,
  PersonActionKind,
  PersonAlert,
  PersonChange,
  PersonField,
} from "../types";

export type PersonErrors = Partial<Record<PersonField, string>>;

export class PersonFieldError extends Error {
  readonly field: PersonField;
  readonly errors: PersonErrors;

  constructor(errors: PersonErrors) {
    const field = (["reason", "email"] as const).find((key) => errors[key]);
    if (!field) throw Error("Faltan los errores del formulario.");
    super(errors[field]);
    this.name = "PersonFieldError";
    this.field = field;
    this.errors = errors;
  }
}

export const hasActiveMfa = (person: Pick<DirectoryPerson, "mfa">) =>
  person.mfa.startsWith("Activa");

/* Motivo por el que una acción no puede hacerse; vacío si puede. */
export function personActionBlocked(
  person: Pick<DirectoryPerson, "status" | "mfa" | "openSessions">,
  kind: PersonActionKind,
): string {
  const blocked = person.status === "Bloqueada";
  const pending = person.status === "Invitación pendiente";
  switch (kind) {
    case "reset-mfa":
      if (blocked) return "Tiene el acceso bloqueado.";
      return hasActiveMfa(person) ? "" : "No tiene la verificación en dos pasos activa.";
    case "close-sessions":
      return person.openSessions > 0 ? "" : "No tiene sesiones abiertas.";
    case "password-link":
      if (pending) return "Todavía no ha aceptado la invitación.";
      return blocked ? "Tiene el acceso bloqueado." : "";
    case "resend-invite":
      return pending ? "" : "No tiene una invitación pendiente.";
    case "block":
      return blocked ? "Ya tiene el acceso bloqueado." : "";
    case "unblock":
      return blocked ? "" : "No tiene el acceso bloqueado.";
  }
}

const normalizeEmail = (value: string) => value.trim().toLowerCase();

export function validatePersonAction(
  person: Pick<DirectoryPerson, "email">,
  kind: PersonActionKind,
  reason: string,
  typedEmail = "",
): PersonErrors {
  const errors: PersonErrors = {};
  if (!reason.trim()) errors.reason = reasonRequiredMessage;
  if (kind === "block" && normalizeEmail(typedEmail) !== normalizeEmail(person.email))
    errors.email = "Escribe el correo de la persona tal como aparece arriba.";
  return errors;
}

export const ticketOf = (reason: string) =>
  reason.trim().match(/^(SOP-\d{4})(?!\d)/i)?.[1].toUpperCase() ?? "";

export const personLabel = (person: Pick<DirectoryPerson, "name" | "email">) =>
  person.name || person.email;

const NONE = "Ninguna";

const success = (title: string, text: string): PersonAlert => ({
  tone: "success",
  title,
  text,
});

export const unsentNotice =
  "Este entorno no envía correos: el envío llegará con el backend.";

export interface PersonOutcome {
  change: PersonChange;
  event: string;
  toast: string;
}

export function personOutcome(
  person: DirectoryPerson,
  kind: PersonActionKind,
  reason: string,
  staff: string,
  today: string,
): PersonOutcome {
  const who = personLabel(person);
  const target = person.email;
  const ticket = ticketOf(reason);
  const base: Omit<PersonChange, "alert"> = {
    status: person.status,
    mfa: person.mfa,
    sessions: person.sessions,
    openSessions: person.openSessions,
    action: person.action,
  };
  const passwordAction = { label: "Enviar enlace de contraseña", kind: "password-link" } as const;
  switch (kind) {
    case "reset-mfa":
      return {
        change: {
          ...base,
          mfa: "Pendiente de configurar",
          sessions: NONE,
          openSessions: 0,
          alert: success(
            "Verificación restablecida",
            `Tendrá que configurarla al entrar. Queda en Auditoría con el motivo ${ticket || "indicado"}.`,
          ),
          action: passwordAction,
        },
        event: `restableció la verificación en dos pasos de ${target}`,
        toast: `Verificación en dos pasos restablecida para ${who}.`,
      };
    case "close-sessions":
      return {
        change: {
          ...base,
          sessions: NONE,
          openSessions: 0,
          alert: success("Sesiones cerradas", "Tendrá que volver a entrar en Estiba."),
        },
        event: `cerró las sesiones abiertas de ${target}`,
        toast: `Sesiones de ${who} cerradas.`,
      };
    case "password-link":
      return {
        change: {
          ...base,
          alert: {
            tone: "",
            title: "Enlace de contraseña registrado",
            text: `Queda en Auditoría. ${unsentNotice}`,
          },
          action: passwordAction,
        },
        event: `registró un enlace de contraseña para ${target}`,
        toast: `Enlace de contraseña registrado para ${who}. El envío llegará con el backend.`,
      };
    case "resend-invite":
      return {
        change: {
          ...base,
          alert: {
            tone: "",
            title: "Reenvío de invitación registrado",
            text: `Queda en Auditoría. ${unsentNotice}`,
          },
          action: { label: "Reenviar invitación", kind: "resend-invite" },
        },
        event: `registró el reenvío de la invitación a ${target}`,
        toast: `Reenvío de invitación registrado para ${who}. El envío llegará con el backend.`,
      };
    case "block":
      return {
        change: {
          ...base,
          status: "Bloqueada",
          sessions: NONE,
          openSessions: 0,
          alert: {
            tone: "danger",
            title: "Acceso bloqueado",
            text: `Lo bloqueó ${staff} el ${today}: ${reason.trim()}`,
          },
          action: { label: "Desbloquear", kind: "unblock" },
        },
        event: `bloqueó el acceso de ${target}`,
        toast: `Acceso de ${who} bloqueado.`,
      };
    case "unblock": {
      const invited = person.joined.startsWith("Invitado");
      return {
        change: {
          ...base,
          status: invited ? "Invitación pendiente" : "Activa",
          alert: success(
            "Acceso desbloqueado",
            `Lo desbloqueó ${staff} el ${today}: ${reason.trim()}`,
          ),
          action: invited
            ? { label: "Reenviar invitación", primary: true, kind: "resend-invite" }
            : passwordAction,
        },
        event: `desbloqueó el acceso de ${target}`,
        toast: `Acceso de ${who} desbloqueado.`,
      };
    }
  }
}
