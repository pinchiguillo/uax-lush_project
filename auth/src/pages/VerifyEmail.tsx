import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Badge, Button } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { authConsumer } from "../consumers/auth";
import { CognitoError } from "../consumers/cognito";
import { useHandoff } from "./useHandoff";

// Cuenta ya confirmada (NotAuthorized), correo nuevo con un código erróneo (CodeMismatch), sin cuenta
// (UserNotFound) o código caducado (ExpiredCode, que solo da una cuenta existente): el mismo mensaje, para que
// /verify-email no revele si el correo tiene cuenta.
const SAME_MESSAGE = ["NotAuthorizedException", "CodeMismatchException", "UserNotFoundException", "ExpiredCodeException"];

/** Mensaje que se muestra si ConfirmSignUp falla. */
// Se exporta para probarla sin DOM: auth no tiene jsdom.
// oxlint-disable-next-line react/only-export-components
export function confirmError(err: unknown): string {
  if (err instanceof CognitoError && SAME_MESSAGE.includes(err.code)) return "El código no es correcto o ha caducado.";
  return err instanceof Error ? err.message : "No se ha podido confirmar el correo.";
}

export function VerifyEmail() {
  const navigate = useNavigate();
  const { search } = useHandoff();
  const [email, setEmail] = useState<string>(useLocation().state?.email ?? "");
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  return (
    <AuthLayout>
      <Badge tone="primary">Verificación pendiente</Badge>
      <h1 className="mt-4">Confirma tu correo</h1>
      <p className="muted mt-2 mb-6">
        Si el correo es nuevo, te llegará un código de activación. Introdúcelo para activar tu cuenta.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          authConsumer.confirmSignUp(email, code).then(
            () => navigate({ pathname: "/login", search }),
            (err) => setError(confirmError(err)),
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
        <label className="form-field">
          Código de activación
          <input
            className="font-mono"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
            value={code}
            onChange={(e) => setCode(e.target.value)}
          />
        </label>
        <Button variant="primary" className="w-full" type="submit">
          Activar cuenta
        </Button>
      </form>
      {/* Quien ya tenía cuenta no recibe código: se le orienta sin revelar si el correo la tiene. */}
      <div className="auth-foot">
        Si ya tenías cuenta,{" "}
        <Link className="text-link" to={{ pathname: "/login", search }}>
          inicia sesión
        </Link>{" "}
        o{" "}
        <Link className="text-link" to={{ pathname: "/forgot-password", search }}>
          recupera tu contraseña
        </Link>
        .
      </div>
    </AuthLayout>
  );
}
