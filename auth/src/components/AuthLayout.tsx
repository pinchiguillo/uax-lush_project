import { useEffect, useRef, type ReactNode } from "react";
import { Logo } from "./index";
import { useAuth } from "../consumers/auth";

export function AuthLayout({ children }: { children: ReactNode }) {
  const { brand } = useAuth();
  const card = useRef<HTMLDivElement>(null);
  // En una SPA el lector de pantalla no anuncia el cambio de vista: el h1 da título y recibe el foco.
  useEffect(() => {
    const heading = card.current?.querySelector("h1");
    if (!heading) return;
    document.title = `${heading.textContent} · ${brand.name}`;
    heading.tabIndex = -1;
    heading.focus();
  }, [brand.name]);
  return (
    <div className="auth-layout">
      <main className="auth-main">
        <div className="auth-header">
          <Logo />
        </div>
        <div className="auth-card" ref={card}>
          {children}
        </div>
        <footer className="text-center mt-6">
          <small className="subtle">
            {brand.name} · Gestión de almacenes e inventario
          </small>
        </footer>
      </main>
    </div>
  );
}
