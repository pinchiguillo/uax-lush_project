import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { Button } from "../components";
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
      <h2>Crea una contraseña nueva</h2>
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
        {error && <p className="alert mb-4">{error}</p>}
        <label className="form-field">
          Nueva contraseña
          <input
            type="password"
            required
            minLength={security.passwordMinLength}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
        </label>
        <label className="form-field">
          Repite la contraseña
          <input
            type="password"
            required
            minLength={security.passwordMinLength}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
        </label>
        <Button variant="primary" className="w-full" type="submit">
          Guardar contraseña
        </Button>
      </form>
    </AuthLayout>
  );
}
