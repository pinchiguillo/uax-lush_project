import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, Icon } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { authConsumer, useAuth } from "../consumers/auth";

export function Register() {
  const { user, security } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState(user.email);
  const [password, setPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState("");

  return (
    <AuthLayout>
      <h2>Crea tu cuenta</h2>
      <p className="muted mt-2 mb-6">
        Accede a la gestión de inventario y trazabilidad con tu equipo.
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
            navigate("/verify-email");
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
        <Button variant="primary" className="w-full mt-4" type="submit">
          Continuar
        </Button>
      </form>
      <div className="auth-foot">
        ¿Ya tienes una cuenta?{" "}
        <Link className="text-link" to="/login">
          Inicia sesión
        </Link>
      </div>
    </AuthLayout>
  );
}
