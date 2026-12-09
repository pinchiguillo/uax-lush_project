import { useEffect } from "react";
import { useNavigate, type NavigateFunction } from "react-router-dom";
import { Button } from "../components";
import { AuthLayout } from "../components/AuthLayout";
import { authConsumer, safeReturnTo } from "../consumers/auth";
import { useHandoff } from "./useHandoff";

/** Revoca la sesión y vuelve al login conservando return_to y state. */
// Se exporta para probarla sin DOM: auth no tiene jsdom.
// oxlint-disable-next-line react/only-export-components
export async function logOut(navigate: NavigateFunction, search: string) {
  await authConsumer.logout();
  navigate({ pathname: "/login", search }, { replace: true });
}

/** true si el Referer es app o backoffice: lo pone el navegador y otra web no puede imitarlo. */
// oxlint-disable-next-line react/only-export-components
export function fromOwnApp(referrer: string) {
  try {
    // safeReturnTo devuelve la misma URL solo si su origen es app o backoffice.
    return new URL(safeReturnTo(referrer)).origin === new URL(referrer).origin;
  } catch {
    return false;
  }
}

/** Lo que hace /logout al abrirse: solo cierra sin preguntar si se llega desde app o backoffice. */
// Se exporta para probar la decisión sin DOM: el efecto que la llama no corre en los tests.
// oxlint-disable-next-line react/only-export-components
export async function autoLogout(referrer: string, navigate: NavigateFunction, search: string) {
  if (fromOwnApp(referrer)) await logOut(navigate, search);
}

// Desde app o backoffice se cierra sin preguntar, como antes. Desde otra web (o sin Referer) se pide
// un clic: si no, cualquier página podría cerrar la sesión de otro (CSRF). No se pide siempre porque
// quien no pulsara el segundo botón dejaría la sesión abierta y /login la reanudaría.
export function Logout() {
  const navigate = useNavigate();
  const { search } = useHandoff();
  const referrer = globalThis.document?.referrer ?? "";
  const confirm = !fromOwnApp(referrer);
  useEffect(() => {
    void autoLogout(referrer, navigate, search);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  if (!confirm) return null;
  return (
    <AuthLayout>
      <h1>Cerrar sesión</h1>
      <p className="muted mt-2 mb-6">Tu sesión sigue abierta en este navegador hasta que la cierres.</p>
      <Button variant="primary" className="w-full" type="button" onClick={() => void logOut(navigate, search)}>
        Cerrar sesión
      </Button>
    </AuthLayout>
  );
}
