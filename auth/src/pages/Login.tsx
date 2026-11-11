import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Icon } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { authConsumer, useAuth } from "../consumers/auth";

export function Login() {
  const { user, security } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState(user.email);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");

  return (
    <AuthLayout>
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
          Correo electrónico
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <label className="form-field">
          Contraseña
          <div className="password-input-wrapper">
            <input
              type={showPassword ? "text" : "password"}
              required
              minLength={security.passwordMinLength}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
            />
            <button
              type="button"
              className="password-toggle"
              aria-label={showPassword ? "Ocultar contraseña" : "Mostrar contraseña"}
              onClick={() => setShowPassword((prev) => !prev)}
            >
              <Icon name={showPassword ? "eyeOff" : "eye"} />
            </button>
          </div>
        </label>
        <div className="flex justify-between items-center my-4">
          <Link className="text-link text-sm" to="/forgot-password">
            ¿Has olvidado la contraseña?
          </Link>
        </div>
        <Button variant="primary" className="w-full" type="submit">
          Entrar
        </Button>
      </form>
      <div className="auth-foot">
        ¿No tienes cuenta?{" "}
        <Link className="text-link" to="/register">
          Crear cuenta
        </Link>
      </div>
    </AuthLayout>
  );
}
