import { useEffect, useState } from "react";

/**
 * Fallback de Suspense y de la carga de datos: mantiene el landmark main y el destino de "Saltar al contenido".
 * La región role=status se monta vacía y se rellena tras un breve retardo, para que
 * los lectores de pantalla la anuncien (una live region insertada con texto no suele
 * anunciarse) y para evitar parpadeos en cargas rápidas.
 */
export function Loading() {
  const [text, setText] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setText("Cargando vista…"), 200);
    return () => clearTimeout(t);
  }, []);
  return (
    <main id="main" className="bo-main" tabIndex={-1} data-loading>
      <p role="status">{text}</p>
    </main>
  );
}
