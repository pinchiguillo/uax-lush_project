import { Link, useLocation } from "react-router-dom";
import { Badge } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { useHandoff } from "./useHandoff";

export function ForgotPasswordSent() {
  const { search } = useHandoff();
  const email: string | undefined = useLocation().state?.email;

  return (
    <AuthLayout>
      <Badge tone="success">Instrucciones enviadas</Badge>
      <h1 className="mt-4">Revisa tu bandeja</h1>
      <p className="muted mt-2 mb-6">
        Si existe una cuenta{email ? ` para ${email}` : ""}, recibirás un código para
        cambiar tu contraseña en unos segundos.
      </p>
      <Link
        className="btn btn-primary w-full"
        to={{ pathname: "/reset-password", search }}
        state={{ email }}
      >
        Ya tengo el código
      </Link>
      <div className="auth-foot">
        <Link className="text-link" to={{ pathname: "/login", search }}>
          Volver al inicio de sesión
        </Link>
      </div>
    </AuthLayout>
  );
}
