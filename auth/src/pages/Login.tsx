import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { Button, PasswordField } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { authConsumer, useAuth } from "../consumers/auth";
import { CognitoError } from "../consumers/cognito";
import { useHandoff } from "./useHandoff";

export function Login() {
  const { security } = useAuth();
  const navigate = useNavigate();
  const { search, deliver } = useHandoff();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

  // Con refresh token guardado se entrega sin enseñar el formulario.
  useEffect(() => {
    if (authConsumer.hasSession()) authConsumer.resume().then(deliver, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function submit() {
    try {
      const result = await authConsumer.login(email, password);
      if ("idToken" in result) return deliver(result.idToken);
      const to = result.challenge === "NEW_PASSWORD_REQUIRED" ? "/reset-password" : "/mfa";
      navigate({ pathname: to, search }, { state: { challenge: result.challenge } });
    } catch (e) {
      if (e instanceof CognitoError && e.code === "UserNotConfirmedException") {
        return navigate({ pathname: "/verify-email", search }, { state: { email } });
      }
      if (e instanceof CognitoError && e.code === "PasswordResetRequiredException") {
        await authConsumer.forgotPassword(email).catch(() => {});
        return navigate({ pathname: "/reset-password", search }, { state: { email } });
      }
      setError(e instanceof Error ? e.message : "No se ha podido iniciar sesión.");
    }
  }

  return (
    <AuthLayout>
      <h1>Hola de nuevo</h1>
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
          setError("");
          void submit();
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
        <PasswordField
          label="Contraseña"
          autoComplete="current-password"
          minLength={security.passwordMinLength}
          value={password}
          onChange={setPassword}
        />
        <div className="flex justify-between items-center my-4">
          <Link className="text-link text-sm" to={{ pathname: "/forgot-password", search }}>
            ¿Has olvidado la contraseña?
          </Link>
        </div>
        <Button variant="primary" className="w-full" type="submit">
          Entrar
        </Button>
      </form>
      <div className="auth-foot">
        ¿No tienes cuenta?{" "}
        <Link className="text-link" to={{ pathname: "/register", search }}>
          Crear cuenta
        </Link>
      </div>
    </AuthLayout>
  );
}
