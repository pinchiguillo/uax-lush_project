import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import {
  ChangeFieldError,
  validateOwnerChange,
} from "../consumers/organizationForm";
import type { ChangeErrors } from "../consumers/organizationForm";
import type { OrganizationRecord } from "../types";
import { EsDialog, EsOrgContext } from "./es";
import { ownerLine } from "./helpers";
import { EsIcon } from "./icons";

export function ChangeOwnerDialog({
  org,
  onClose,
  onRequested,
}: {
  org: OrganizationRecord;
  onClose: () => void;
  onRequested: (organization: OrganizationRecord) => void;
}) {
  const { accountManagers, accountPolicy } = useBackoffice();
  const others = accountManagers.filter((m) => m.id !== org.ownerId);
  const [owner, setOwner] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<ChangeErrors>({});
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);
  const focusPending = useRef(false);

  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    document.getElementById("co-owner")?.focus();
  }, [errors]);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setFailure("");
    const found = validateOwnerChange(
      org,
      owner,
      accountManagers.map((m) => m.id),
    );
    if (Object.keys(found).length) {
      focusPending.current = true;
      return setErrors(found);
    }
    setSaving(true);
    try {
      onRequested(
        await backofficeConsumer.requestOwnerTransfer(org.id, owner, reason),
      );
    } catch (error) {
      setSaving(false);
      if (error instanceof ChangeFieldError) {
        focusPending.current = true;
        setErrors(error.errors);
      } else
        setFailure(
          error instanceof Error
            ? error.message
            : "No se ha podido solicitar el traspaso.",
        );
    }
  };

  return (
    <EsDialog
      title="Solicitar traspaso de cuenta"
      describedBy="co-desc"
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
            type="submit"
            form="co-form"
            disabled={saving}
          >
            <EsIcon name="people" />
            Solicitar traspaso
          </button>
        </>
      }
    >
      <form id="co-form" className="ao-form" noValidate onSubmit={submit}>
        <p id="co-desc" style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
          {org.ownerId ? (
            <>
              Ahora lleva la cuenta <strong>{org.owner}</strong>.
            </>
          ) : (
            "Todavía no tiene gestor de cuenta."
          )}
        </p>
        <EsOrgContext name={org.name} code={org.code} />

        <div className="es-alert" role="note">
          <EsIcon name="mail" />
          <div className="es-alert__body">
            <span className="es-alert__title">El traspaso no se aplica solo</span>
            <span className="es-alert__text">
              Tiene un plazo de {accountPolicy.ownerTransferDays} días. Hasta que
              se resuelva, {ownerLine(org)}.
            </span>
          </div>
        </div>

        {failure && (
          <div className="es-alert es-alert--danger" role="alert">
            <EsIcon name="alert" />
            <div className="es-alert__body">
              <span className="es-alert__title">No se ha solicitado</span>
              <span className="es-alert__text">{failure}</span>
            </div>
          </div>
        )}

        <div className="es-field">
          <label className="es-label" htmlFor="co-owner">
            Nuevo gestor <span className="es-label__opt">(obligatorio)</span>
          </label>
          <select
            className={`es-select${errors.owner ? " es-input--error" : ""}`}
            id="co-owner"
            value={owner}
            aria-required="true"
            aria-invalid={Boolean(errors.owner)}
            aria-describedby={errors.owner ? "co-owner-error" : undefined}
            onChange={(e) => {
              setOwner(e.target.value);
              setErrors((current) => ({ ...current, owner: undefined }));
            }}
          >
            <option value="">Elige un gestor</option>
            {others.map((m) => (
              <option key={m.id} value={m.id}>
                {m.name}
              </option>
            ))}
          </select>
          {errors.owner && (
            <span className="es-hint es-hint--error" id="co-owner-error">
              <EsIcon name="alert" size="sm" />
              {errors.owner}
            </span>
          )}
        </div>

        <div className="es-field">
          <label className="es-label" htmlFor="co-reason">
            Motivo <span className="es-label__opt">(opcional)</span>
          </label>
          <textarea
            className="es-input"
            id="co-reason"
            rows={3}
            style={{ height: "auto", padding: "8px 12px", resize: "vertical" }}
            value={reason}
            aria-describedby="co-reason-hint"
            onChange={(e) => setReason(e.target.value)}
          />
          <span className="es-hint" id="co-reason-hint">
            Si lo escribes, queda en Auditoría y en el registro de actividad de{" "}
            {org.name}.
          </span>
        </div>
      </form>
    </EsDialog>
  );
}
