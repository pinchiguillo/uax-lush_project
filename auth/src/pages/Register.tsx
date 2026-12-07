import { useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, PasswordField } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { authConsumer, useAuth } from "../consumers/auth";
import { CognitoError } from "../consumers/cognito";
import { useHandoff } from "./useHandoff";

/** Alta en Cognito: el mensaje de error que se muestra, o null para seguir a /verify-email. */
// Se exporta para probarla sin DOM: auth no tiene jsdom.
// oxlint-disable-next-line react/only-export-components
export async function trySignUp(email: string, password: string): Promise<string | null> {
  try {
    await authConsumer.signUp(email, password);
    return null;
  } catch (err) {
    // Un correo con cuenta sigue igual que uno nuevo, como en el login y la recuperación: no se revela si existe.
    if (err instanceof CognitoError && err.code === "UsernameExistsException") {
      // Si la cuenta no está confirmada le llega un código nuevo; si lo está, el fallo se calla.
      await authConsumer.resendConfirmationCode(email).catch(() => {});
      return null;
    }
    return err instanceof Error ? err.message : "No se ha podido crear la cuenta.";
  }
}

export function Register() {
  const { security } = useAuth();
  const navigate = useNavigate();
  const { search } = useHandoff();
  const [email, setEmail] = useState("");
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
          setError("");
          void trySignUp(email, password).then((message) =>
            message === null
              ? navigate({ pathname: "/verify-email", search }, { state: { email } })
              : setError(message),
          );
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
        <Link className="text-link" to={{ pathname: "/login", search }}>
          Inicia sesión
        </Link>
      </div>
    </AuthLayout>
  );
}
