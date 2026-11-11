import { Link } from "react-router-dom";
import { Badge } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { useAuth } from "../consumers/auth";

export function VerifyEmail() {
  const { user, organizations, activeOrgId } = useAuth();
  const organization = organizations.find((org) => org.id === activeOrgId);

  return (
    <AuthLayout>
      <Badge tone="primary">Verificación pendiente</Badge>
      <h2 className="mt-4">Confirma tu correo</h2>
      <p className="muted mt-2 mb-6">
        Hemos enviado un enlace de activación a {user.email}. Confírmalo
        para acceder a {organization?.name ?? "la plataforma"}.
      </p>
      <Link className="btn btn-primary w-full" to="/organizations">
        Continuar a la organización
      </Link>
    </AuthLayout>
  );
}
