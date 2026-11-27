import { useState } from "react";
import { Navigate, useLocation, useNavigate } from "react-router-dom";
import { Button } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { authConsumer, useAuth } from "../consumers/auth";
import { CognitoError } from "../consumers/cognito";
import { useHandoff } from "./useHandoff";

export function Mfa() {
  const { security } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const { search, deliver } = useHandoff();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

  // Solo se entra tras un reto de login: sin él no hay nada que verificar.
  if (location.state?.challenge !== "SOFTWARE_TOKEN_MFA") {
    return <Navigate to={{ pathname: "/login", search }} replace />;
  }

  return (
    <AuthLayout>
      <h1>Escribe tu código</h1>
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
          authConsumer.respondChallenge(code).then(deliver, (err) => {
            // Sin reto en memoria (recarga) o con session caducada hay que volver a empezar.
            if (err instanceof CognitoError && ["NoChallenge", "NotAuthorizedException"].includes(err.code)) {
              return navigate({ pathname: "/login", search }, { replace: true });
            }
            setError(err instanceof Error ? err.message : "No se ha podido verificar el código.");
          });
        }}
      >
        {error && <p className="alert mb-4" role="alert">{error}</p>}
        <label className="form-field">
          Código de verificación
          <input
            className="font-mono tracking-widest text-center text-lg"
            inputMode="numeric"
            autoComplete="one-time-code"
            required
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
    </AuthLayout>
  );
}
