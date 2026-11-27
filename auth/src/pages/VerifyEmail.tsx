import { useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { Badge, Button } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { authConsumer } from "../consumers/auth";
import { CognitoError } from "../consumers/cognito";
import { useHandoff } from "./useHandoff";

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
        Te hemos enviado un código de activación. Introdúcelo para activar tu cuenta.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          authConsumer.confirmSignUp(email, code).then(
            () => navigate({ pathname: "/login", search }),
            (err) => {
              if (err instanceof CognitoError && err.code === "ExpiredCodeException") {
                return navigate({ pathname: "/expired-link", search });
              }
              setError(err instanceof Error ? err.message : "No se ha podido confirmar el correo.");
            },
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
      <div className="auth-foot">
        <Link className="text-link" to={{ pathname: "/login", search }}>
          Ir al inicio de sesión
        </Link>
      </div>
    </AuthLayout>
  );
}
