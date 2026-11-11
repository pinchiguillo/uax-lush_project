import type { ReactNode } from "react";
import { Logo } from "./index";
import { useAuth } from "../consumers/auth";

export function AuthLayout({ children }: { children: ReactNode }) {
  const { brand } = useAuth();
  return (
    <div className="auth-layout">
      <main className="auth-main">
        <div className="auth-header">
          <Logo />
        </div>
        <div className="auth-card">{children}</div>
        <footer className="text-center mt-6">
          <small className="subtle">
            {brand.name} · Gestión de almacenes e inventario
          </small>
        </footer>
      </main>
    </div>
  );
}
