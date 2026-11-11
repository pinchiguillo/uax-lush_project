import { Link } from "react-router-dom";
import { Badge } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { useAuth } from "../consumers/auth";

export function ForgotPasswordSent() {
  const { user } = useAuth();

  return (
    <AuthLayout>
      <Badge tone="success">Instrucciones enviadas</Badge>
      <h2 className="mt-4">Revisa tu bandeja</h2>
      <p className="muted mt-2 mb-6">
        Si existe una cuenta para {user.email}, recibirás un enlace para
        cambiar tu contraseña en unos segundos.
      </p>
      <Link className="btn btn-primary w-full" to="/reset-password">
        Abrir enlace de demostración
      </Link>
      <div className="auth-foot">
        <Link className="text-link" to="/login">
          Volver al inicio de sesión
        </Link>
      </div>
    </AuthLayout>
  );
}
