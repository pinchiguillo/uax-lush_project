import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Avatar, Badge, Icon, Logo, WarehouseBadge } from "@estiba/ui";
import { sessionConsumer, useSession } from "../consumers/sessions";

export function OrganizationChooser() {
  const { user, organizations, activeOrgId } = useSession();
  const navigate = useNavigate();
  const [notice, setNotice] = useState(
    "Selecciona una organización disponible para continuar.",
  );

  return (
    <div className="min-h-screen flex flex-col justify-between bg-surface p-6">
      <header className="flex items-center justify-between py-4 border-b border-border/40 max-w-2xl mx-auto w-full">
        <Logo />
      </header>
      <main className="max-w-2xl mx-auto w-full my-auto py-8">
        <div className="panel p-8 bg-surface-raised border border-border rounded-xl shadow-sm">
          <h1 className="text-2xl font-bold tracking-tight">Hola, {user.firstName}</h1>
          <p className="muted mt-2 mb-6 text-sm">
            Elige la organización con la que vas a trabajar. Podrás cambiarla
            cuando quieras desde la barra superior.
          </p>
          <div className="space-y-3">
            {organizations.map((org) => (
              <button
                key={org.id}
                type="button"
                className={`w-full p-4 border rounded-lg flex items-center gap-4 text-left transition hover:border-primary cursor-pointer ${
                  activeOrgId === org.id
                    ? "border-primary bg-primary/5 shadow-sm"
                    : "border-border bg-surface"
                }`}
                onClick={() => {
                  if (org.available === false) {
                    setNotice(
                      `${org.name} no incluye datos de demostración en este entorno local.`,
                    );
                    return;
                  }
                  void sessionConsumer.selectOrganization(org.id).then(() => {
                    navigate("/");
                  });
                }}
              >
                <Avatar name={org.name} />
                <div className="grow min-w-0">
                  <h2 className="font-semibold text-base text-ink">{org.name}</h2>
                  <p className="muted text-sm mt-0.5">{org.role}</p>
                  <div className="flex flex-wrap gap-2 mt-2">
                    {org.warehouses.map((c, index) => (
                      <WarehouseBadge key={c} code={c} colorIndex={index + 1} />
                    ))}
                  </div>
                </div>
                {org.available !== false ? (
                  <span className="text-ink-secondary p-1" aria-hidden="true">
                    <Icon name="arrow" />
                  </span>
                ) : (
                  <Badge tone="neutral">Sin datos de demo</Badge>
                )}
              </button>
            ))}
          </div>
          <p className="alert my-4 text-sm" role="status">
            {notice}
          </p>
          <div className="flex justify-between text-xs muted pt-4 border-t border-border mt-6">
            <span>{user.email}</span>
            <Link className="text-link text-primary hover:underline" to="/">
              Ir al panel principal
            </Link>
          </div>
        </div>
      </main>
      <footer className="max-w-2xl mx-auto w-full text-center text-xs muted py-4">
        Estiba · Gestión de almacenes e inventario
      </footer>
    </div>
  );
}

export default OrganizationChooser;
