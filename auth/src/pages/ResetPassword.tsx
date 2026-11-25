import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button, PasswordField } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { useAuth } from "../consumers/auth";

export function ResetPassword() {
  const { security, brand } = useAuth();
  const navigate = useNavigate();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");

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
          navigate("/login");
        }}
      >
        {error && <p className="alert mb-4" role="alert">{error}</p>}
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
