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
      <h1 className="mt-4">Confirma tu correo</h1>
      <p className="muted mt-2 mb-6">
        Hemos enviado un enlace de activación a {user.email}. Confírmalo
        para acceder a {organization?.name ?? "la plataforma"}.
      </p>
      {/* La selección de organización vive en app/: tras confirmar, se inicia sesión. */}
      <Link className="btn btn-primary w-full" to="/login">
        Ir al inicio de sesión
      </Link>
    </AuthLayout>
  );
}
