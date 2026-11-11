import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Badge, Icon, Logo, WarehouseBadge } from "../components";
import { authConsumer, useAuth } from "../consumers/auth";

export function OrganizationChooser() {
  const { user, organizations, activeOrgId } = useAuth();
  const navigate = useNavigate();
  const [notice, setNotice] = useState(
    "Selecciona una organización disponible para continuar.",
  );

  return (
    <div className="org-chooser-page">
      <header className="auth-top">
        <Logo />
      </header>
      <main className="org-chooser">
        <div className="org-chooser-box">
          <h1>Hola, {user.firstName}</h1>
          <p className="muted mt-2 mb-6">
            Elige la organización con la que vas a trabajar. Podrás cambiarla
            cuando quieras desde la barra superior.
          </p>
          <div className="org-card-list">
            {organizations.map((org) => (
              <button
                key={org.id}
                type="button"
                className={`org-card org-card-button ${activeOrgId === org.id ? "active" : ""}`}
                onClick={() => {
                  if (org.available === false) {
                    setNotice(
                      `${org.name} no incluye datos de demostración en este entorno local.`,
                    );
                    return;
                  }
                  void authConsumer.selectOrganization(org.id).then(() => {
                    const appUrl = (import.meta as { env?: Record<string, string> }).env?.VITE_APP_URL;
                    if (appUrl) {
                      window.location.href = appUrl;
                    } else {
                      navigate("/");
                    }
                  });
                }}
              >
                <span className="avatar" aria-hidden="true">
                  {org.initials}
                </span>
                <div className="grow min-w-0">
                  <h2>{org.name}</h2>
                  <p className="muted text-sm mt-0.5">{org.role}</p>
                  <div className="flex flex-wrap gap-2 mt-3">
                    {org.warehouses.map((c, index) => (
                      <WarehouseBadge key={c} code={c} colorIndex={index + 1} />
                    ))}
                  </div>
                </div>
                {org.available !== false ? (
                  <span className="icon-button" aria-hidden="true">
                    <Icon name="arrow" />
                  </span>
                ) : (
                  <Badge>Sin datos de demo</Badge>
                )}
              </button>
            ))}
          </div>
          <p className="alert my-4" role="status">
            {notice}
          </p>
          <div className="org-chooser-footer">
            <span>{user.email}</span>
            <Link className="text-link" to="/login">
              Volver al acceso
            </Link>
          </div>
        </div>
      </main>
    </div>
  );
}
