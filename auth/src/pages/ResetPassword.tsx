import { useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { Button, PasswordField } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { authConsumer, useAuth } from "../consumers/auth";
import { CognitoError } from "../consumers/cognito";
import { useHandoff } from "./useHandoff";

// Dos usos: con el código del correo (recuperación) o, con el reto
// NEW_PASSWORD_REQUIRED del login, solo la contraseña nueva.
export function ResetPassword() {
  const { security, brand } = useAuth();
  const navigate = useNavigate();
  const { search, deliver } = useHandoff();
  const location = useLocation();
  const challengeMode = location.state?.challenge === "NEW_PASSWORD_REQUIRED";
  const [email, setEmail] = useState<string>(location.state?.email ?? "");
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");

  async function submit() {
    try {
      if (challengeMode) return deliver(await authConsumer.respondChallenge(password));
      await authConsumer.confirmForgotPassword(email, code, password);
      navigate({ pathname: "/login", search });
    } catch (e) {
      if (e instanceof CognitoError && e.code === "ExpiredCodeException") {
        return navigate({ pathname: "/expired-link", search });
      }
      if (e instanceof CognitoError && e.code === "NoChallenge") {
        return navigate({ pathname: "/login", search }, { replace: true });
      }
      setError(e instanceof Error ? e.message : "No se ha podido cambiar la contraseña.");
    }
  }

  return (
    <AuthLayout>
      <h1>Crea una contraseña nueva</h1>
      <p className="muted mt-2 mb-6">
        Elige una contraseña que no hayas usado antes en {brand.name}.
      </p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (password.length < security.passwordMinLength || password !== confirmPassword) {
            setError(
              `Las contraseñas deben coincidir y tener al menos ${security.passwordMinLength} caracteres.`,
            );
            return;
          }
          setError("");
          void submit();
        }}
      >
        {error && <p className="alert mb-4" role="alert">{error}</p>}
        {!challengeMode && (
          <>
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
              Código recibido por correo
              <input
                className="font-mono"
                inputMode="numeric"
                autoComplete="one-time-code"
                required
                value={code}
                onChange={(e) => setCode(e.target.value)}
              />
            </label>
          </>
        )}
        <PasswordField
          label="Nueva contraseña"
          autoComplete="new-password"
          minLength={security.passwordMinLength}
          value={password}
          onChange={setPassword}
        />
        <PasswordField
          label="Repite la contraseña"
          autoComplete="new-password"
          minLength={security.passwordMinLength}
          value={confirmPassword}
          onChange={setConfirmPassword}
        />
        <Button variant="primary" className="w-full" type="submit">
          Guardar contraseña
        </Button>
      </form>
    </AuthLayout>
  );
}
