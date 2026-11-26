import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { useAuth } from "../consumers/auth";

export function ForgotPassword() {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [email, setEmail] = useState(user.email);
  const [error, setError] = useState("");

  return (
    <AuthLayout>
      <h1>Recuperar contraseña</h1>
      <p className="muted mt-2 mb-6">
        Introduce el correo con el que te diste de alta y te enviaremos
        un enlace para cambiarla.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!email.includes("@")) {
            setError("Introduce un correo válido.");
            return;
          }
          navigate("/forgot-password/sent");
        }}
      >
        {error && <p className="alert mb-4" role="alert">{error}</p>}
        <label className="form-field">
          Correo electrónico
          <input
            type="email"
            required
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
        </label>
        <Button variant="primary" className="w-full mt-4" type="submit">
          Enviar instrucciones
        </Button>
      </form>
      <div className="auth-foot">
        <Link className="text-link" to="/login">
          Volver al inicio de sesión
        </Link>
      </div>
    </AuthLayout>
  );
}
