import { useEffect, useRef, useState } from "react";
import type { PlanOption, ThemePreference } from "../types";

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

export function useCtrlK(onPress: () => void) {
  const handler = useRef(onPress);
  useEffect(() => {
    handler.current = onPress;
  });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.key.toLowerCase() !== "k") return;
      e.preventDefault();
      if (!document.querySelector('[aria-modal="true"]')) handler.current();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);
}

export function usePopover<T extends HTMLElement = HTMLDivElement>() {
  const [open, setOpen] = useState(false);
  const ref = useRef<T>(null);
  useEffect(() => {
    if (!open) return;
    const onPointer = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("mousedown", onPointer);
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("mousedown", onPointer);
      window.removeEventListener("keydown", onKey);
    };
  }, [open]);
  return { open, setOpen, ref };
}

/** Publica la altura real de la barra superior como --shell-top-h en el marco. */
export function useShellTop() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const top = ref.current;
    const shell = top?.parentElement;
    if (!top || !shell) return;
    const sync = () =>
      shell.style.setProperty("--shell-top-h", `${top.offsetHeight}px`);
    sync();
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(sync);
    ro.observe(top);
    return () => ro.disconnect();
  }, []);
  return ref;
}
