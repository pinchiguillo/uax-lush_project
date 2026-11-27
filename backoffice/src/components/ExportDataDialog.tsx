import { useState } from "react";
import { backofficeConsumer } from "../consumers/backoffice";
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
  onRequested: (organization: OrganizationRecord, filename: string) => void;
}) {
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState("");

  const submit = async () => {
    if (saving) return;
    setFailure("");
    setSaving(true);
    try {
      const { blob, filename } = await backofficeConsumer.requestOrganizationExport(org.id);
      const link = document.createElement("a");
      link.href = URL.createObjectURL(blob);
      link.download = filename;
      link.click();
      URL.revokeObjectURL(link.href);
      onRequested(org, filename);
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
      describedBy="ex-desc"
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
            aria-disabled={saving}
            onClick={() => void submit()}
          >
            <EsIcon name="download" />
            Exportar datos
          </button>
        </>
      }
    >
      <div className="ao-form">
        <p id="ex-desc" style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
          Se descarga un fichero JSON con los datos de la organización. Queda en
          Auditoría.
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
      </div>
    </EsDialog>
  );
}
