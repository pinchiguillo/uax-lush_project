import { useState } from "react";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import type { OrganizationRecord } from "../types";
import { EsDialog, EsOrgContext } from "./es";
import { EsIcon } from "./icons";

export function ExportDataDialog({
  org,
  onClose,
  onRequested,
}: {
  org: OrganizationRecord;
  onClose: () => void;
  onRequested: (organization: OrganizationRecord, email: string) => void;
}) {
  const { accountManagers } = useBackoffice();
  const manager = accountManagers.find((m) => m.name === org.owner);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");

  const submit = async () => {
    if (saving) return;
    setFailure("");
    setSaving(true);
    try {
      const recipient = await backofficeConsumer.requestOrganizationExport(org.id);
      onRequested(org, recipient.email);
    } catch (error) {
      setSaving(false);
      setFailure(
        error instanceof Error
          ? error.message
          : "No se ha podido pedir la exportación.",
      );
    }
  };

  return (
    <EsDialog
      title="Exportar sus datos"
      describedBy={manager ? "ex-desc" : "ex-desc ex-recipient"}
      onClose={() => {
        if (!saving) onClose();
      }}
      footer={
        <>
          <button
            className="es-btn es-btn--ghost"
            type="button"
            disabled={saving}
            onClick={onClose}
          >
            Cancelar
          </button>
          <button
            className="es-btn es-btn--primary"
            type="button"
            aria-disabled={saving || !manager}
            aria-describedby={manager ? undefined : "ex-recipient"}
            onClick={() => {
              if (manager) void submit();
            }}
          >
            <EsIcon name="download" />
            Exportar datos
          </button>
        </>
      }
    >
      <div className="ao-form">
        <p id="ex-desc" style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
          La exportación incluirá su ficha, sus almacenes y sus personas.
        </p>
        <EsOrgContext name={org.name} code={org.code} />

        {failure && (
          <div className="es-alert es-alert--danger" role="alert">
            <EsIcon name="alert" />
            <div className="es-alert__body">
              <span className="es-alert__title">No se ha pedido</span>
              <span className="es-alert__text">{failure}</span>
            </div>
          </div>
        )}

        <div className="es-alert">
          <EsIcon name="mail" />
          <div className="es-alert__body">
            <span className="es-alert__title">
              Los datos se enviarán al correo del gestor de la cuenta
            </span>
            <span className="es-alert__text" id="ex-recipient">
              {manager
                ? `${manager.name}, ${manager.email}`
                : "Esta organización no tiene gestor con correo."}
            </span>
          </div>
        </div>
      </div>
    </EsDialog>
  );
}
