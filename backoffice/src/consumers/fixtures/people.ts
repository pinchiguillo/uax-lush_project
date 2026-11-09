import type { DirectoryPerson } from "../../types";
import { organizationIds, personIds } from "./ids";

const mfaApp = "Activa, con app de autenticación";
const passwordLink = {
  label: "Enviar enlace de contraseña",
  kind: "password-link",
} as const;

export const people: DirectoryPerson[] = [
  {
    id: personIds.jr,
    name: "Jorge Ruiz",
    email: "jorge.ruiz@example.com",
    status: "Activa",
    last: "Hace 3 h",
    joined: "4 abr 2025",
    mfa: mfaApp,
    sessions: "2, en Chrome y en la app de Android",
    openSessions: 2,
    orgs: [
      {
        name: "Norvia Distribución",
        orgId: organizationIds["ORG-0412"],
        role: "Responsable",
        warehouses: [
          { code: "BCN-02", tone: 2, role: "Responsable" },
          { code: "MAD-01", tone: 1, role: "Solo consulta" },
          { code: "VLC-03", tone: 3, role: "Solo consulta" },
          { code: "SVQ-04", tone: 4, role: "Sin acceso" },
        ],
        note: "",
      },
    ],
    alert: {
      tone: "warning",
      title: "6 intentos fallidos del código hoy",
      text: "El último, hace 4 min. Dice que ha cambiado de móvil (SOP-2290).",
    },
    action: {
      label: "Restablecer la verificación",
      primary: true,
      kind: "reset-mfa",
    },
    resetReason: "SOP-2290: ha cambiado de móvil",
  },
  {
    id: personIds.jm,
    name: "Jorge Martín",
    email: "jorge.martin@example.com",
    status: "Activa",
    last: "22 oct",
    joined: "19 ene 2025",
    mfa: mfaApp,
    sessions: "Ninguna",
    openSessions: 0,
    orgs: [
      {
        name: "Papelera del Turia",
        orgId: organizationIds["ORG-0326"],
        role: "Solo consulta",
        warehouses: [],
        note: "En los 6 almacenes",
      },
    ],
    action: passwordLink,
  },
  {
    id: personIds.js,
    name: "Jorgina Sala",
    email: "jorgina.sala@example.com",
    status: "Activa",
    last: "Hace 50 min",
    joined: "3 feb 2025",
    mfa: "Activa, con SMS",
    sessions: "1, en Safari",
    openSessions: 1,
    orgs: [
      {
        name: "Agroval Cooperativa",
        orgId: organizationIds["ORG-0377"],
        role: "Administradora",
        warehouses: [],
        note: "En los 2 almacenes",
      },
      {
        name: "Bodegas Ribera Alta",
        orgId: organizationIds["ORG-0198"],
        role: "Solo consulta",
        warehouses: [],
        note: "En los 2 almacenes",
      },
    ],
    action: passwordLink,
  },
  {
    id: personIds.jrp,
    name: "Jorge Ruiz Prieto",
    email: "jruizprieto@example.com",
    status: "Activa",
    last: "22 oct",
    joined: "30 may 2024",
    mfa: "Sin activar",
    sessions: "Ninguna",
    openSessions: 0,
    orgs: [
      {
        name: "Frío Levante",
        orgId: organizationIds["ORG-0219"],
        role: "Operario",
        warehouses: [],
        note: "En 1 de los 2 almacenes",
      },
    ],
    alert: {
      tone: "",
      title: "Su organización está suspendida",
      text: "Frío Levante tiene un cobro pendiente. Hasta que se resuelva, nadie de la organización puede entrar.",
    },
    action: passwordLink,
  },
  {
    id: personIds.jp,
    name: "",
    email: "jorge.p@example.com",
    status: "Invitación pendiente",
    last: "Nunca",
    joined: "Invitado el 15 oct",
    mfa: "Sin activar",
    sessions: "Ninguna",
    openSessions: 0,
    orgs: [
      {
        name: "Mercado Hostelero del Sur",
        orgId: organizationIds["ORG-0738"],
        role: "Operario",
        warehouses: [],
        note: "Invitado por Elena Ortiz",
      },
    ],
    alert: {
      tone: "",
      title: "Aún no ha aceptado la invitación",
      text: "Irene Campos la reenvió el 22 oct. Caduca el 29 oct.",
    },
    action: {
      label: "Reenviar invitación",
      primary: true,
      kind: "resend-invite",
    },
  },
  {
    id: personIds.jv,
    name: "Jorge Vidal",
    email: "jorge.vidal@example.com",
    status: "Bloqueada",
    last: "16 oct",
    joined: "22 jul 2025",
    mfa: mfaApp,
    sessions: "Ninguna",
    openSessions: 0,
    orgs: [
      {
        name: "Química Nervión",
        orgId: organizationIds["ORG-0484"],
        role: "Responsable",
        warehouses: [],
        note: "En el único almacén",
      },
    ],
    alert: {
      tone: "danger",
      title: "Acceso bloqueado",
      text: "Lo bloqueó Óscar Pita el 19 oct a petición de Química Nervión: ya no trabaja allí.",
    },
    action: { label: "Desbloquear", kind: "unblock" },
  },
];

/* Totales de la plataforma: la lista de arriba es una muestra. */
export const peopleTotals = { people: "2.140" };
