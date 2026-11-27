import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Avatar, Badge, Icon, WarehouseBadge } from "../ui";
import { sessionConsumer, useSession } from "../consumers/sessions";

export function OrganizationChooser() {
  const { user, organizations, activeOrgId, invitations } = useSession();
  const navigate = useNavigate();
  const [notice, setNotice] = useState("");
  const [name, setName] = useState("");
  const run = (action: Promise<unknown>, done?: () => void) =>
    action.then(done).catch((e) => setNotice(e instanceof Error ? e.message : "No se pudo completar la acción."));

  return (
    // Ya va dentro del Shell: sin cabecera, main ni pie propios.
    <div className="max-w-2xl mx-auto w-full py-8">
        <div className="panel p-8 bg-surface-raised border border-border rounded-xl shadow-sm">
          <h1 className="text-2xl font-bold tracking-tight">Hola, {user.firstName || user.name}</h1>
          <p className="muted mt-2 mb-6 text-sm">
            Elige la organización con la que vas a trabajar. Podrás cambiarla
            cuando quieras desde la barra superior. Selecciona una organización
            disponible para continuar.
          </p>
          <div className="space-y-3">
            {organizations.map((org) => (
              <button
                key={org.id}
                type="button"
                aria-current={activeOrgId === org.id ? "true" : undefined}
                className={`w-full p-4 border rounded-lg flex items-center gap-4 text-left transition ${
                  org.available === false ? "" : "hover:border-primary cursor-pointer"
                } ${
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
                  sessionConsumer
                    .selectOrganization(org.id)
                    .then(() => navigate("/"))
                    .catch((e) =>
                      setNotice(e instanceof Error ? e.message : "No se pudo seleccionar la organización."),
                    );
                }}
              >
                <Avatar name={org.name} />
                <div className="grow min-w-0">
                  <h2 className="font-semibold text-base text-ink">
                    {org.name}
                    {activeOrgId === org.id && <Badge tone="primary">Activa</Badge>}
                  </h2>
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
          {invitations.length > 0 && (
            <div className="mt-6 space-y-2">
              <h2 className="font-semibold text-base text-ink">Invitaciones pendientes</h2>
              {invitations.map((i) => (
                <div key={i.id} className="p-3 border border-border rounded-lg flex items-center gap-3">
                  <span className="grow text-sm">{i.organization} · {i.role}</span>
                  <button type="button" className="btn" onClick={() => void run(sessionConsumer.acceptInvitation(i.id))}>Aceptar</button>
                  <button type="button" className="btn" onClick={() => void run(sessionConsumer.rejectInvitation(i.id))}>Rechazar</button>
                </div>
              ))}
            </div>
          )}
          <form
            className="mt-6 flex gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              void run(sessionConsumer.createOrganization(name.trim()), () => navigate("/"));
            }}
          >
            <input
              className="input grow"
              aria-label="Nombre de la organización"
              placeholder="Nombre de la organización"
              value={name}
              onChange={(e) => setName(e.target.value)}
              maxLength={120}
              required
            />
            <button type="submit" className="btn btn-primary">Crear organización</button>
          </form>
          {notice && (
            <p className="alert my-4 text-sm" role="alert">
              {notice}
            </p>
          )}
          <div className="flex justify-between text-xs muted pt-4 border-t border-border mt-6">
            <span>{user.email}</span>
            <Link className="text-link text-primary hover:underline" to="/">
              Ir al panel principal
            </Link>
          </div>
        </div>
    </div>
  );
}

export default OrganizationChooser;
