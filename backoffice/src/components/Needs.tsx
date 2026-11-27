import { useEffect } from "react";
import type { ReactNode } from "react";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import { EsEmpty } from "./es";
import { Loading } from "./Loading";

/* Pide los recursos que necesita la vista y la pinta cuando están: «Cargando» mientras no hay
   dato y, si falla, el aviso con «Reintentar». Con un dato ya cargado, una recarga no la oculta. */
export function Needs({ on, children }: { on: string[]; children: ReactNode }) {
  const { status } = useBackoffice();
  const keys = on.join(",");
  const pending = on.some((k) => !status[k]?.loaded || status[k].stale);
  useEffect(() => {
    if (pending) void backofficeConsumer.ensure(...keys.split(","));
  }, [keys, pending]);

  const failed = on.map((k) => status[k]).find((s) => s?.error && !s.loaded);
  if (failed?.error) {
    return (
      <main id="main" className="bo-main" tabIndex={-1}>
        <EsEmpty icon="alert" as="h1" title="No se han podido cargar los datos" text={failed.error.detail}>
          <button
            className="es-btn es-btn--sm"
            type="button"
            onClick={() => void backofficeConsumer.retry(...on.filter((k) => status[k]?.error))}
          >
            Reintentar
          </button>
        </EsEmpty>
      </main>
    );
  }
  return on.every((k) => status[k]?.loaded) ? <>{children}</> : <Loading />;
}
