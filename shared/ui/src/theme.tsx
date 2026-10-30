import { createContext, useContext, useEffect, useState } from "react";
import type { ReactNode } from "react";
import { BrandContext } from "./branding";
export type Theme = "light" | "dark" | "system";
export function resolveTheme(theme: Theme, systemDark: boolean) {
  return theme === "system" ? (systemDark ? "dark" : "light") : theme;
}
const ThemeContext = createContext<{
  theme: Theme;
  setTheme: (theme: Theme) => void;
}>({ theme: "system", setTheme: () => {} });
export function ThemeProvider({ children }: { children: ReactNode }) {
  const brand = useContext(BrandContext);
  const [theme, setTheme] = useState<Theme>(() => {
    try {
      const t = localStorage.getItem("estiba-theme");
      return t === "dark" || t === "light" ? t : "system";
    } catch {
      return "system";
    }
  });
  useEffect(() => {
    const media = matchMedia("(prefers-color-scheme: dark)");
    const apply = () => {
      document.documentElement.dataset.theme = resolveTheme(
        theme,
        media.matches,
      );
    };
    apply();
    try {
      localStorage.setItem("estiba-theme", theme);
    } catch {
      /* Storage may be disabled. */
    }
    media.addEventListener("change", apply);
    const sync = (e: StorageEvent) => {
      if (e.key === "estiba-theme")
        setTheme(
          e.newValue === "light" || e.newValue === "dark"
            ? e.newValue
            : "system",
        );
    };
    window.addEventListener("storage", sync);
    return () => {
      media.removeEventListener("change", apply);
      window.removeEventListener("storage", sync);
    };
  }, [theme]);
  useEffect(() => {
    document.title = brand.name;
    const entries = Object.entries(brand.colors || {});
    entries.forEach(([key, value]) =>
      document.documentElement.style.setProperty(`--${key}`, value),
    );
    if (brand.fontFamily)
      document.documentElement.style.setProperty(
        "--font-sans",
        brand.fontFamily,
      );
    const favicon = document.querySelector<HTMLLinkElement>('link[rel="icon"]');
    const previous = favicon?.href;
    if (favicon && brand.favicon) favicon.href = brand.favicon;
    return () => {
      entries.forEach(([key]) =>
        document.documentElement.style.removeProperty(`--${key}`),
      );
      document.documentElement.style.removeProperty("--font-sans");
      if (favicon && previous) favicon.href = previous;
    };
  }, [brand]);
  return (
    <ThemeContext.Provider value={{ theme, setTheme }}>
      {children}
    </ThemeContext.Provider>
  );
}
export function ThemeSelect() {
  const { theme, setTheme } = useContext(ThemeContext);
  return (
    <label className="theme-select">
      <span>Tema</span>
      <select
        aria-label="Tema de la aplicación"
        value={theme}
        onChange={(e) => setTheme(e.target.value as Theme)}
      >
        <option value="system">Sistema</option>
        <option value="light">Claro</option>
        <option value="dark">Oscuro</option>
      </select>
    </label>
  );
}
