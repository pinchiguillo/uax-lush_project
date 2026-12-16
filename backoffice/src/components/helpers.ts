import { useEffect, useRef, useState, type RefObject } from "react";
import type { PlanOption, ThemePreference } from "../types";

/* Quién lleva la cuenta; sin gestor no se interpola «Sin gestor» como si fuera un nombre. */
export const ownerLine = (o: { owner: string; ownerId: string }) =>
  o.ownerId ? `${o.owner} sigue llevando la cuenta` : "la cuenta sigue sin gestor";
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

export const initials = (name: string) =>
  name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .split(" ")
    .map((word) => word[0])
    .slice(0, 2)
    .join("");

export const plural = (n: number, one: string, many: string) =>
  `${n} ${n === 1 ? one : many}`;

export const planTerms = (plan: PlanOption) =>
  `${plural(plan.warehouses, "almacén", "almacenes")}, ${plural(plan.people, "persona", "personas")} · ${plan.price} € al mes más IVA`;

export const eur = (value: number) =>
  `${value.toLocaleString("es-ES", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
    useGrouping: "always",
  })} €`;

// Se revoca con retraso: Safari y Firefox arrancan la descarga de forma asíncrona.
export function downloadBlob(name: string, blob: Blob) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadCsv(name: string, rows: string[][]) {
  const safe = (s: string) =>
    '"' + (/^[=+@-]/.test(s) ? "'" + s : s).replaceAll('"', '""') + '"';
  downloadBlob(
    name,
    new Blob(["\uFEFF" + rows.map((r) => r.map(safe).join(";")).join("\n")], {
      type: "text/csv;charset=utf-8",
    }),
  );
}

export const resolveTheme = (theme: ThemePreference, systemDark: boolean) =>
  theme === "system" ? (systemDark ? "dark" : "light") : theme;

export const applyTheme = (theme: ThemePreference) => {
  document.documentElement.dataset.theme = resolveTheme(
    theme,
    matchMedia("(prefers-color-scheme: dark)").matches,
  );
};

export function useAppliedTheme(theme: ThemePreference) {
  useEffect(() => {
    applyTheme(theme);
    if (theme !== "system") return;
    const media = matchMedia("(prefers-color-scheme: dark)");
    const onChange = () => applyTheme(theme);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, [theme]);
}

const APP_TITLE = "Backoffice de Estiba";

/** Título del documento por vista (WCAG 2.4.2): "Vista · Backoffice de Estiba". Sin título, solo el nombre de la app. */
export function useDocumentTitle(title?: string) {
  useEffect(() => {
    document.title = title ? `${title} · ${APP_TITLE}` : APP_TITLE;
  }, [title]);
}

export function useCtrlK(onPress: () => void) {
  const handler = useRef(onPress);
  useEffect(() => {
    handler.current = onPress;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return;
      // Con un diálogo modal abierto no se secuestra el atajo del navegador.
      if (document.querySelector('[aria-modal="true"]')) return;
      e.preventDefault();
      handler.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

/**
 * Popover con cierre por clic fuera (pointerdown), Escape y al llevar el foco fuera
 * del contenedor. Escape devuelve el foco a `triggerRef` cuando estaba dentro del
 * contenedor, e ignora eventos ya gestionados (defaultPrevented). En el buscador
 * global el contenedor engloba el input, así que escribir no cierra y Tab fuera sí.
 */
export function usePopover<T extends HTMLElement = HTMLDivElement>(
  options: {
    triggerRef?: RefObject<HTMLElement | null>;
    /* Solo para los tests, que pintan en servidor y no pueden pulsar. */
    initialOpen?: boolean;
  } = {},
) {
  const { triggerRef, initialOpen = false } = options;
  const [open, setOpen] = useState(initialOpen);
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const container = ref.current;
    const onPointer = (e: PointerEvent) => {
      if (!container?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || e.defaultPrevented) return;
      if (container?.contains(document.activeElement)) triggerRef?.current?.focus();
      setOpen(false);
    };
    // relatedTarget nulo = clic en zona no enfocable (incluido el propio panel): no cierra.
    const onFocusOut = (e: FocusEvent) => {
      const next = e.relatedTarget as Node | null;
      if (next && !container?.contains(next)) setOpen(false);
    };
    window.addEventListener("pointerdown", onPointer);
    window.addEventListener("keydown", onKey);
    container?.addEventListener("focusout", onFocusOut);
    return () => {
      window.removeEventListener("pointerdown", onPointer);
      window.removeEventListener("keydown", onKey);
      container?.removeEventListener("focusout", onFocusOut);
    };
  }, [open, triggerRef]);
  return { open, setOpen, ref };
}

/**
 * Texto para una región live que se actualiza con un pequeño retardo, para no
 * anunciar cada pulsación de tecla: solo el resultado cuando el usuario se detiene.
 */
export function useDebouncedAnnouncement(text: string, delay = 400) {
  const [announced, setAnnounced] = useState(text);
  useEffect(() => {
    const t = setTimeout(() => setAnnounced(text), delay);
    return () => clearTimeout(t);
  }, [text, delay]);
  return announced;
}

/** Publica la altura real de la barra superior como --shell-top-h en el marco. */
export function useShellTop() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const top = ref.current;
    const shell = top?.parentElement;
    if (!top || !shell) return;
    // También en <html>: el scroll-padding del documento no hereda de .shell.
    const root = document.documentElement;
    const sync = () => {
      const h = `${top.offsetHeight}px`;
      shell.style.setProperty("--shell-top-h", h);
      root.style.setProperty("--shell-top-h", h);
    };
    sync();
    const cleanup = () => root.style.removeProperty("--shell-top-h");
    if (typeof ResizeObserver === "undefined") return cleanup;
    const ro = new ResizeObserver(sync);
    ro.observe(top);
    return () => {
      ro.disconnect();
      cleanup();
    };
  }, []);
  return ref;
}
