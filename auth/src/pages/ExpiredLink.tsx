import { Link } from "react-router-dom";
import { Badge } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { useAuth } from "../consumers/auth";

export function ExpiredLink() {
  const { security } = useAuth();

  return (
    <AuthLayout>
      <Badge tone="danger">Enlace caducado</Badge>
      <h1 className="mt-4">Este enlace ya no es válido</h1>
      <p className="muted mt-2 mb-6">
        Los enlaces de seguridad caducan a los {security.linkExpiryMinutes} minutos o al usarse
        una vez.
      </p>
      <Link className="btn btn-primary w-full" to="/forgot-password">
        Solicitar un enlace nuevo
      </Link>
    </AuthLayout>
  );
}
