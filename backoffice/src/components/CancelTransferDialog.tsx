import { useState } from "react";
import { backofficeConsumer } from "../consumers/backoffice";
import type { OrganizationRecord } from "../types";
import { EsDialog, EsOrgContext } from "./es";

export function CancelTransferDialog({
  org,
  onClose,
  onCancelled,
}: {
  org: OrganizationRecord;
  onClose: () => void;
  onCancelled: (organization: OrganizationRecord) => void;
}) {
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);

  const submit = async () => {
    if (saving) return;
    setFailure("");
    setSaving(true);
    try {
      onCancelled(await backofficeConsumer.cancelOwnerTransfer(org.id));
    } catch (error) {
      setSaving(false);
      setFailure(
        error instanceof Error
          ? error.message
          : "No se ha podido cancelar el traspaso.",
      );
    }
  };

  return (
    <EsDialog
      title="Cancelar el traspaso"
      describedBy="ct-desc"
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
            Volver
          </button>
          <button
            className="es-btn es-btn--danger"
            type="button"
            disabled={saving}
            onClick={submit}
          >
            Cancelar traspaso
          </button>
        </>
      }
    >
      <div className="ao-form">
        <p id="ct-desc" style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
          La cuenta no pasará a {org.transfer?.to}
          {org.ownerId ? (
            <>
              ; seguirá llevándola <strong>{org.owner}</strong>
            </>
          ) : (
            "; la cuenta seguirá sin gestor"
          )}
          . La cancelación queda registrada en
          Auditoría.
        </p>
        <EsOrgContext name={org.name} code={org.code} />
        {failure && (
          <div className="es-alert es-alert--danger" role="alert">
            <div className="es-alert__body">
              <span className="es-alert__title">No se ha cancelado</span>
              <span className="es-alert__text">{failure}</span>
            </div>
          </div>
        )}
      </div>
    </EsDialog>
  );
}
