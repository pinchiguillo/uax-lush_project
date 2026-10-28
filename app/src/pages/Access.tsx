import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import {
  useBrand,
  Avatar,
  Badge,
  Button,
  Icon,
  Logo,
  Modal,
  ThemeSelect,
  WarehouseBadge,
} from "@estiba/ui";
export function OrganizationChooser() {
  return (
    <>
      <header className="auth-top">
        <Logo />
        <ThemeSelect />
      </header>
      <main className="mx-auto max-w-2xl px-5 py-8">
        <h1>Hola, Lucía</h1>
        <p className="muted mt-2 mb-7">
          Elige la organización con la que vas a trabajar. Podrás cambiarla
          cuando quieras desde la barra superior.
        </p>
        {[
          [
            "Norvia Distribución",
            "Administradora, 4 almacenes",
            "MAD-01,BCN-02,VLC-03,SVQ-04",
          ],
          [
            "Agroval Cooperativa",
            "Responsable de almacén, 2 almacenes",
            "LOG-01,HSC-02",
          ],
          ["Transportes Ferrán", "Solo consulta, 1 almacén", "ZAZ-01"],
        ].map(([name, role, wh], i) => (
          <div className="org-card" key={name}>
            <Avatar name={name} />
            <div>
              <h3>{name}</h3>
              <p className="muted text-sm mt-1">{role}</p>
              <div className="flex gap-2 mt-3">
                {wh.split(",").map((c) => (
                  <WarehouseBadge key={c} code={c} />
                ))}
              </div>
            </div>
            {i === 0 ? (
              <Link to="/" aria-label="Abrir Norvia Distribución">
                <Icon name="arrow" />
              </Link>
            ) : (
              <Badge>Sin datos de demo</Badge>
            )}
          </div>
        ))}
        <p className="alert mt-6">
          La vista previa incluye Norvia Distribución. La selección de otras
          organizaciones y las invitaciones se conectarán al backend.
        </p>
        <div className="flex justify-between text-sm mt-7">
          <span className="muted">lucia.martin@example.com</span>
          <Link className="text-link" to="/login">
            Volver al acceso
          </Link>
        </div>
      </main>
    </>
  );
}
export function Access() {
  const brand = useBrand();
  const { pathname } = useLocation(),
    navigate = useNavigate();
  const [email, setEmail] = useState(""),
    [password, setPassword] = useState(""),
    [repeat, setRepeat] = useState(""),
    [show, setShow] = useState(false),
    [message, setMessage] = useState(""),
    [modal, setModal] = useState(""),
    [invited, setInvited] = useState(false);
  const register = pathname === "/register",
    forgot = pathname === "/forgot-password",
    sent = pathname === "/forgot-password/sent",
    verify = pathname === "/verify-email",
    mfa = pathname === "/mfa",
    reset = pathname === "/reset-password",
    expired = pathname === "/expired-link";
  const title = register
    ? "Crea tu cuenta"
    : forgot
      ? "Recupera tu contraseña"
      : sent
        ? "Revisa tu correo"
        : verify
          ? "Confirma tu correo"
          : mfa
            ? "Escribe tu código"
            : reset
              ? "Crea una contraseña nueva"
              : expired
                ? "Este enlace ya no sirve"
                : "Hola de nuevo";
  const description = register
    ? "Elige cómo empiezas. Después podrás crear más organizaciones o unirte a otras."
    : forgot
      ? `Escribe el correo con el que entras en ${brand.name} y te enviaremos un enlace para crear una nueva.`
      : sent
        ? "Si existe una cuenta con este correo, recibirás un enlace para crear una contraseña nueva."
        : verify
          ? "Abre el enlace de tu correo para activar tu cuenta."
          : mfa
            ? "Es el código de 6 dígitos de tu aplicación de autenticación."
            : reset
              ? "Al guardarla se cerrarán las sesiones abiertas en otros dispositivos."
              : expired
                ? "Ha caducado o ya se había usado. Pide uno nuevo."
                : "Entra para ver el stock y la actividad de tus almacenes.";
  return (
    <>
      <header className="auth-top">
        <Link to="/login">
          <Logo />
        </Link>
        <div className="flex items-center gap-5">
          <ThemeSelect />
          <Link className="text-link" to="/">
            Ver demo
          </Link>
        </div>
      </header>
      <main className="auth-main">
        <div className="auth-card">
          <h1>{title}</h1>
          <p className="muted">{description}</p>
          <p className="text-xs subtle mt-4">
            Prototipo de acceso · No se enviarán credenciales ni correos.
          </p>
          {message && (
            <p className="alert mt-5" role="status">
              {message}
            </p>
          )}
          {sent || verify || expired ? (
            <div className="mt-7">
              <Icon name={expired ? "clock" : "mail"} size={36} />
              <p className="muted my-5">
                {expired
                  ? "Solicita un enlace nuevo para continuar."
                  : "La entrega de correo se habilitará al conectar el servicio de identidad."}
              </p>
              <Button
                variant="primary"
                onClick={() =>
                  expired
                    ? navigate("/forgot-password")
                    : setMessage(
                        "No se ha enviado ningún correo: el servicio de identidad aún no está conectado.",
                      )
                }
              >
                {expired ? "Pedir un enlace nuevo" : "Reenviar el enlace"}
              </Button>
              <Link className="text-link mt-5" to="/login">
                Volver a entrar
              </Link>
            </div>
          ) : (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (reset && password !== repeat) {
                  setMessage("Las contraseñas no coinciden.");
                  return;
                }
                setMessage(
                  "El servicio de identidad aún no está conectado. Puedes explorar la aplicación con «Ver demo».",
                );
              }}
            >
              {register && (
                <>
                  <fieldset className="mb-6">
                    <legend className="font-semibold mb-3">
                      Cómo empiezas
                    </legend>
                    <div className="grid grid-cols-2 gap-3">
                      <label className="check-field">
                        <input
                          type="radio"
                          name="start"
                          checked={!invited}
                          onChange={() => setInvited(false)}
                        />
                        Empiezo con mi empresa
                      </label>
                      <label className="check-field">
                        <input
                          type="radio"
                          name="start"
                          checked={invited}
                          onChange={() => setInvited(true)}
                        />
                        Me ha invitado mi equipo
                      </label>
                    </div>
                  </fieldset>
                  <label className="form-field">
                    Nombre y apellidos
                    <input required autoComplete="name" />
                  </label>
                </>
              )}
              {!mfa && !reset && (
                <label className="form-field">
                  Correo electrónico
                  <input
                    type="email"
                    required
                    autoComplete="email"
                    value={email}
                    onChange={(e) => setEmail(e.target.value)}
                    placeholder="nombre@empresa.es"
                  />
                </label>
              )}
              {!forgot && !mfa && (
                <label className="form-field">
                  {reset ? "Contraseña nueva" : "Contraseña"}
                  <span className="password-field">
                    <input
                      type={show ? "text" : "password"}
                      required
                      minLength={register || reset ? 8 : 1}
                      pattern={
                        register || reset
                          ? "(?=.*[A-Za-z])(?=.*[0-9]).{8,}"
                          : undefined
                      }
                      title="Al menos 8 caracteres, una letra y un número"
                      autoComplete={
                        register || reset ? "new-password" : "current-password"
                      }
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                    />
                    <button
                      className="icon-button"
                      type="button"
                      aria-label={
                        show ? "Ocultar contraseña" : "Mostrar contraseña"
                      }
                      onClick={() => setShow(!show)}
                    >
                      <Icon name={show ? "eyeOff" : "eye"} />
                    </button>
                  </span>
                  {(register || reset) && (
                    <small>
                      Al menos 8 caracteres, con una letra y un número.
                    </small>
                  )}
                </label>
              )}
              {reset && (
                <label className="form-field">
                  Repite la contraseña
                  <input
                    type={show ? "text" : "password"}
                    required
                    autoComplete="new-password"
                    value={repeat}
                    onChange={(e) => setRepeat(e.target.value)}
                  />
                </label>
              )}
              {mfa && (
                <label className="form-field">
                  Código de verificación
                  <input
                    required
                    inputMode="numeric"
                    autoComplete="one-time-code"
                    pattern="[0-9]{6}"
                    maxLength={6}
                    placeholder="000000"
                    className="text-center text-2xl tracking-widest"
                  />
                </label>
              )}
              {register ? (
                <>
                  <label className="check-field mb-3">
                    <input type="checkbox" required />
                    <span>
                      He leído y acepto las{" "}
                      <button
                        type="button"
                        className="text-link"
                        onClick={() =>
                          setModal(
                            "Las condiciones y la política de privacidad aún no tienen una URL definida en el diseño.",
                          )
                        }
                      >
                        condiciones y la política de privacidad
                      </button>
                      .
                    </span>
                  </label>
                  <label className="check-field mb-6">
                    <input type="checkbox" />
                    Quiero recibir novedades de {brand.name} por correo.
                    Opcional.
                  </label>
                </>
              ) : (
                !forgot &&
                !reset && (
                  <label className="check-field mb-6">
                    <input type="checkbox" />
                    {mfa
                      ? "Confiar en este dispositivo"
                      : "No cerrar sesión en este dispositivo"}
                  </label>
                )
              )}
              <Button type="submit" variant="primary">
                {register
                  ? invited
                    ? "Crear cuenta y unirme"
                    : "Crear cuenta"
                  : forgot
                    ? "Enviar el enlace"
                    : mfa
                      ? "Verificar"
                      : reset
                        ? "Guardar y entrar"
                        : "Entrar"}
              </Button>
              {!register && !forgot && !mfa && !reset && (
                <Link className="text-link mt-4" to="/forgot-password">
                  ¿Has olvidado tu contraseña?
                </Link>
              )}
              {mfa && (
                <button
                  type="button"
                  className="text-link mt-4"
                  onClick={() =>
                    setModal(
                      "La recuperación por código se conectará al servicio de identidad.",
                    )
                  }
                >
                  Usa un código de recuperación
                </button>
              )}
              {!forgot && !mfa && !reset && (
                <>
                  <p className="text-center muted my-5 text-xs">
                    o continúa con
                  </p>
                  <div className="grid grid-cols-2 gap-3">
                    {["Google", "Microsoft"].map((p) => (
                      <Button
                        key={p}
                        type="button"
                        onClick={() =>
                          setModal(
                            `${p} aún no está configurado como proveedor de acceso.`,
                          )
                        }
                      >
                        {p}
                      </Button>
                    ))}
                  </div>
                </>
              )}
            </form>
          )}
        </div>
        <div className="auth-foot">
          {register ? (
            <>
              ¿Ya tienes cuenta?{" "}
              <Link className="text-link" to="/login">
                Entrar
              </Link>
            </>
          ) : (
            <>
              ¿Aún no tienes cuenta?{" "}
              <Link className="text-link" to="/register">
                Crear una cuenta
              </Link>
            </>
          )}
        </div>
        <div className="text-center">
          <Link to="/organizations" className="text-link">
            Explorar la demo sin iniciar sesión <Icon name="arrow" size={14} />
          </Link>
        </div>
      </main>
      {modal && (
        <Modal title="Pendiente de configuración" onClose={() => setModal("")}>
          <p>{modal}</p>
        </Modal>
      )}
    </>
  );
}
