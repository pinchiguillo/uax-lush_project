import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { authConsumer } from "../consumers/auth";
import { useHandoff } from "./useHandoff";

export function ForgotPassword() {
  const navigate = useNavigate();
  const { search } = useHandoff();
  const [email, setEmail] = useState("");
  const [error, setError] = useState("");

  return (
    <AuthLayout>
      <h1>Recuperar contraseña</h1>
      <p className="muted mt-2 mb-6">
        Introduce el correo con el que te diste de alta y te enviaremos
        un código para cambiarla.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (!email.includes("@")) {
            setError("Introduce un correo válido.");
            return;
          }
          authConsumer.forgotPassword(email).then(
            () => navigate({ pathname: "/forgot-password/sent", search }, { state: { email } }),
            (err) => setError(err instanceof Error ? err.message : "No se ha podido enviar el código."),
          );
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
        <Link className="text-link" to={{ pathname: "/login", search }}>
          Volver al inicio de sesión
        </Link>
      </div>
    </AuthLayout>
  );
}
