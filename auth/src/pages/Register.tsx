import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, PasswordField } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { authConsumer, useAuth } from "../consumers/auth";

export function Register() {
  const { user, security } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState(user.email);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  return (
    <AuthLayout>
      <h1>Crea tu cuenta</h1>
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
        {error && <p className="alert mb-4" role="alert">{error}</p>}
        <label className="form-field">
          Correo de trabajo
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <PasswordField
          label="Contraseña"
          autoComplete="new-password"
          minLength={security.passwordMinLength}
          value={password}
          onChange={setPassword}
        />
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
