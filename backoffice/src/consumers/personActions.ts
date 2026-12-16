import { reasonRequiredMessage } from "./organizationForm";
import type {
  DirectoryPerson,
  PersonActionKind,
  PersonAlert,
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

/* Motivo por el que una acción no puede hacerse; vacío si puede. Lo que el cliente no sabe
   (el MFA sin cargar, las sesiones abiertas) lo decide el servidor. */
export function personActionBlocked(
  person: Pick<DirectoryPerson, "status" | "mfa">,
  kind: PersonActionKind,
): string {
  const blocked = person.status === "Bloqueada";
  const pending = person.status === "Invitación pendiente";
  // La fila de una invitación solo admite reenviarla: las demás acciones son de personas con cuenta.
  if (pending && kind !== "resend-invite") return "Todavía no ha aceptado la invitación.";
  switch (kind) {
    case "reset-mfa":
      if (blocked) return "Tiene el acceso bloqueado.";
      return person.mfa === "Sin activar" ? "No tiene la verificación en dos pasos activa." : "";
    case "close-sessions":
      return "";
    case "password-link":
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

const success = (title: string, text: string): PersonAlert => ({
  tone: "success",
  title,
  text,
});

export interface PersonOutcome {
  /* Aviso de la fila tras la acción. */
  alert: PersonAlert;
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
  const ticket = ticketOf(reason);
  switch (kind) {
    case "reset-mfa":
      return {
        alert: success(
          "Verificación restablecida",
          `Tendrá que configurarla al entrar. Queda en Auditoría con el motivo ${ticket || "indicado"}.`,
        ),
        toast: `Verificación en dos pasos restablecida para ${who}.`,
      };
    case "close-sessions":
      return {
        alert: success("Sesiones cerradas", "Tendrá que volver a entrar en Estiba."),
        toast: `Sesiones de ${who} cerradas.`,
      };
    case "password-link":
      return {
        alert: success(
          "Enlace de contraseña enviado",
          "Cognito le envía un código para elegir una contraseña nueva. Queda en Auditoría.",
        ),
        toast: `Enlace de contraseña enviado a ${who}.`,
      };
    case "resend-invite":
      return {
        alert: success("Invitación reenviada", "Queda en Auditoría."),
        toast: `Invitación reenviada a ${who}.`,
      };
    case "block":
      return {
        alert: {
          tone: "danger",
          title: "Acceso bloqueado",
          text: `Lo bloqueó ${staff} el ${today}: ${reason.trim()}`,
        },
        toast: `Acceso de ${who} bloqueado.`,
      };
    case "unblock":
      return {
        alert: success(
          "Acceso desbloqueado",
          `Lo desbloqueó ${staff} el ${today}: ${reason.trim()}`,
        ),
        toast: `Acceso de ${who} desbloqueado.`,
      };
  }
}
