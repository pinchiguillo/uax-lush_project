import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Badge, Button, Icon, Logo, WarehouseBadge } from "@estiba/ui";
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
                    navigate("/");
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

export function Access() {
  const { user, organizations, activeOrgId, security, brand } = useAuth();
  const organization = organizations.find((org) => org.id === activeOrgId);
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const [email, setEmail] = useState(user.email),
    [password, setPassword] = useState(""),
    [confirmPassword, setConfirmPassword] = useState(""),
    [code, setCode] = useState(""),
    [error, setError] = useState("");
  const view =
    {
      "/register": "register",
      "/forgot-password": "forgot",
      "/forgot-password/sent": "sent",
      "/verify-email": "verify",
      "/mfa": "mfa",
      "/reset-password": "reset",
      "/expired-link": "expired",
    }[pathname] || "login";
  return (
    <div className="auth-layout">
      <aside className="auth-brand">
        <Logo />
        <div>
          <p className="eyebrow">Operaciones de almacén</p>
          <h1>Controla entradas, ubicaciones y salidas desde un único panel</h1>
          <p className="muted mt-4">
            Inventario por ubicación, recepciones, picking, expediciones y
            traspasos entre almacenes con trazabilidad de cada movimiento.
          </p>
          <dl className="auth-metrics">
            <div>
              <dt>Almacenes activos</dt>
              <dd>Multi-sede</dd>
            </div>
            <div>
              <dt>Trazabilidad</dt>
              <dd>Lote y ubicación</dd>
            </div>
            <div>
              <dt>Permisos</dt>
              <dd>Por almacén y rol</dd>
            </div>
          </dl>
        </div>
        <small className="subtle">
          {brand.name} · Gestión de almacenes e inventario
        </small>
      </aside>
      <main className="auth-main">
        <div className="auth-card">
          {view === "login" && (
            <>
              <h2>Hola de nuevo</h2>
              <p className="muted mt-2 mb-6">
                Introduce tus datos para entrar en tu espacio de trabajo.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!email.includes("@") || password.length < security.passwordMinLength) {
                    setError(
                      `Introduce un correo válido y una contraseña de al menos ${security.passwordMinLength} caracteres.`,
                    );
                    return;
                  }
                  void authConsumer.login(email).then(() => {
                    navigate("/mfa");
                  });
                }}
              >
                {error && <p className="alert mb-4">{error}</p>}
                <label className="form-field">
                  Correo de trabajo
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
                <label className="form-field">
                  Contraseña
                  <input
                    type="password"
                    required
                    minLength={security.passwordMinLength}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
                <div className="flex justify-between items-center mb-5 text-sm">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" defaultChecked /> Mantener la sesión
                    iniciada
                  </label>
                  <Link className="text-link" to="/forgot-password">
                    ¿Has olvidado tu contraseña?
                  </Link>
                </div>
                <Button variant="primary" className="w-full" type="submit">
                  Entrar
                </Button>
              </form>
              <p className="mt-6 text-sm muted">
                ¿Primera vez en {brand.name}?{" "}
                <Link className="text-link" to="/register">
                  Crear una cuenta
                </Link>
              </p>
            </>
          )}
          {view === "register" && (
            <>
              <h2>Crea tu cuenta</h2>
              <p className="muted mt-2 mb-6">
                Configura tu organización y tu primer almacén en menos de dos
                minutos.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (password.length < security.passwordMinLength) {
                    setError(
                      `La contraseña debe tener al menos ${security.passwordMinLength} caracteres.`,
                    );
                    return;
                  }
                  navigate("/verify-email");
                }}
              >
                {error && <p className="alert mb-4">{error}</p>}
                <div className="grid grid-cols-2 gap-3">
                  <label className="form-field">
                    Nombre
                    <input required defaultValue={user.firstName} />
                  </label>
                  <label className="form-field">
                    Apellidos
                    <input required defaultValue={user.lastName} />
                  </label>
                </div>
                <label className="form-field">
                  Correo de trabajo
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
                <label className="form-field">
                  Organización
                  <input required defaultValue={organization?.name ?? ""} />
                </label>
                <label className="form-field">
                  Contraseña
                  <input
                    type="password"
                    required
                    minLength={security.passwordMinLength}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                  <small>Mínimo {security.passwordMinLength} caracteres, con letras y números.</small>
                </label>
                <Button variant="primary" className="w-full" type="submit">
                  Crear cuenta
                </Button>
              </form>
              <p className="mt-6 text-sm muted">
                ¿Ya tienes cuenta?{" "}
                <Link className="text-link" to="/login">
                  Iniciar sesión
                </Link>
              </p>
            </>
          )}
          {view === "forgot" && (
            <>
              <h2>Recuperar contraseña</h2>
              <p className="muted mt-2 mb-6">
                Te enviaremos un enlace para restablecerla. Caduca a los {security.linkExpiryMinutes}{" "}
                minutos.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  navigate("/forgot-password/sent");
                }}
              >
                <label className="form-field">
                  Correo de trabajo
                  <input
                    type="email"
                    required
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                  />
                </label>
                <Button variant="primary" className="w-full" type="submit">
                  Enviar enlace
                </Button>
              </form>
              <p className="mt-6 text-sm">
                <Link className="text-link" to="/login">
                  Volver a iniciar sesión
                </Link>
              </p>
            </>
          )}
          {view === "sent" && (
            <>
              <Badge tone="success">Correo enviado</Badge>
              <h2 className="mt-4">Revisa tu bandeja de entrada</h2>
              <p className="muted mt-2 mb-6">
                Si existe una cuenta para {email}, recibirás un enlace para
                cambiar tu contraseña en unos segundos.
              </p>
              <Link className="btn btn-primary w-full" to="/reset-password">
                Abrir enlace de demostración
              </Link>
            </>
          )}
          {view === "verify" && (
            <>
              <Badge tone="primary">Verificación pendiente</Badge>
              <h2 className="mt-4">Confirma tu correo</h2>
              <p className="muted mt-2 mb-6">
                Hemos enviado un enlace de activación a {email}. Confírmalo
                para acceder a {organization?.name}.
              </p>
              <Link className="btn btn-primary w-full" to="/organizations">
                Continuar a la organización
              </Link>
            </>
          )}
          {view === "mfa" && (
            <>
              <h2>Escribe tu código</h2>
              <p className="muted mt-2 mb-6">
                Abre tu aplicación de autenticación e introduce el código de {security.mfaDigits}{" "}
                dígitos.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!new RegExp(`^\\d{${security.mfaDigits}}$`).test(code)) {
                    setError(`Introduce los ${security.mfaDigits} dígitos numéricos del código.`);
                    return;
                  }
                  navigate("/organizations");
                }}
              >
                {error && <p className="alert mb-4">{error}</p>}
                <label className="form-field">
                  Código de verificación
                  <input
                    className="font-mono tracking-widest text-center text-lg"
                    inputMode="numeric"
                    pattern={`\\d{${security.mfaDigits}}`}
                    maxLength={security.mfaDigits}
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                  />
                </label>
                <Button variant="primary" className="w-full" type="submit">
                  Verificar y continuar
                </Button>
              </form>
            </>
          )}
          {view === "reset" && (
            <>
              <h2>Crea una contraseña nueva</h2>
              <p className="muted mt-2 mb-6">
                Elige una contraseña que no hayas usado antes en {brand.name}.
              </p>
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  if (password.length < security.passwordMinLength || password !== confirmPassword) {
                    setError(
                      `Las contraseñas deben coincidir y tener al menos ${security.passwordMinLength} caracteres.`,
                    );
                    return;
                  }
                  navigate("/login");
                }}
              >
                {error && <p className="alert mb-4">{error}</p>}
                <label className="form-field">
                  Nueva contraseña
                  <input
                    type="password"
                    required
                    minLength={security.passwordMinLength}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                  />
                </label>
                <label className="form-field">
                  Repite la contraseña
                  <input
                    type="password"
                    required
                    minLength={security.passwordMinLength}
                    value={confirmPassword}
                    onChange={(e) => setConfirmPassword(e.target.value)}
                  />
                </label>
                <Button variant="primary" className="w-full" type="submit">
                  Guardar contraseña
                </Button>
              </form>
            </>
          )}
          {view === "expired" && (
            <>
              <Badge tone="danger">Enlace caducado</Badge>
              <h2 className="mt-4">Este enlace ya no es válido</h2>
              <p className="muted mt-2 mb-6">
                Los enlaces de seguridad caducan a los {security.linkExpiryMinutes} minutos o al usarse
                una vez.
              </p>
              <Link className="btn btn-primary w-full" to="/forgot-password">
                Solicitar un enlace nuevo
              </Link>
            </>
          )}
        </div>
      </main>
    </div>
  );
}
