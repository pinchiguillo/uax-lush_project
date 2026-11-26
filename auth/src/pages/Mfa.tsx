import { useState } from "react";
import { Button } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { useAuth } from "../consumers/auth";

export function Mfa() {
  const { security } = useAuth();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");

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
          const appUrl =
            (import.meta as { env?: Record<string, string> }).env?.VITE_APP_URL ||
            "http://localhost:5190";
          window.location.href = appUrl;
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
