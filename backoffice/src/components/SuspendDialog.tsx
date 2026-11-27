import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { backofficeConsumer } from "../consumers/backoffice";
import {
  ChangeFieldError,
  matchesOrganizationName,
  validateSuspension,
} from "../consumers/organizationForm";
import type { ChangeErrors } from "../consumers/organizationForm";
import type { OrganizationRecord } from "../types";
import { EsDialog, EsOrgContext } from "./es";
import { EsIcon } from "./icons";

export function SuspendDialog({
  org,
  onClose,
  onSuspended,
}: {
  org: OrganizationRecord;
  onClose: () => void;
  onSuspended: (organization: OrganizationRecord) => void;
}) {
  const [typed, setTyped] = useState("");
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<ChangeErrors>({});
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);
  const focusPending = useRef(false);

  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    document.getElementById("su-reason")?.focus();
  }, [errors]);

  const confirmed = matchesOrganizationName(typed, org.name);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving || !confirmed) return;
    setFailure("");
    const found = validateSuspension(reason);
    if (Object.keys(found).length) {
      focusPending.current = true;
      return setErrors(found);
    }
    setSaving(true);
    try {
      onSuspended(await backofficeConsumer.suspendOrganization(org.id, reason));
    } catch (error) {
      setSaving(false);
      if (error instanceof ChangeFieldError) {
        focusPending.current = true;
        setErrors(error.errors);
      } else
        setFailure(
          error instanceof Error
            ? error.message
            : "No se ha podido suspender la organización.",
        );
    }
  };

  return (
    <EsDialog
      title="Suspender la organización"
      describedBy="su-desc"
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
            className="es-btn es-btn--danger"
            type="submit"
            form="su-form"
            disabled={saving || !confirmed}
          >
            <EsIcon name="ban" />
            Suspender
          </button>
        </>
      }
    >
      <form id="su-form" className="ao-form" noValidate onSubmit={submit}>
        <p id="su-desc" style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
          La organización pasa a Suspendida y queda en Auditoría. Todavía no
          bloquea la app: sus personas pueden seguir entrando.
        </p>
        <EsOrgContext name={org.name} code={org.code} />

        {failure && (
          <div className="es-alert es-alert--danger" role="alert">
            <EsIcon name="alert" />
            <div className="es-alert__body">
              <span className="es-alert__title">No se ha suspendido</span>
              <span className="es-alert__text">{failure}</span>
            </div>
          </div>
        )}

        <div className="es-field">
          <label className="es-label" htmlFor="su-reason">
            Motivo <span className="es-label__opt">(obligatorio)</span>
          </label>
          <textarea
            className={`es-input${errors.reason ? " es-input--error" : ""}`}
            id="su-reason"
            rows={3}
            style={{ height: "auto", padding: "8px 12px", resize: "vertical" }}
            value={reason}
            aria-required="true"
            aria-invalid={Boolean(errors.reason)}
            aria-describedby="su-reason-hint"
            onChange={(e) => {
              setReason(e.target.value);
              setErrors({});
            }}
          />
          {errors.reason ? (
            <span className="es-hint es-hint--error" id="su-reason-hint">
              <EsIcon name="alert" size="sm" />
              {errors.reason}
            </span>
          ) : (
            <span className="es-hint" id="su-reason-hint">
              Queda en Auditoría y en el registro de actividad de {org.name}.
            </span>
          )}
        </div>

        <div className="es-field">
          <label className="es-label" htmlFor="su-name">
            Escribe el nombre de la organización
          </label>
          <input
            className="es-input"
            id="su-name"
            type="text"
            autoComplete="off"
            value={typed}
            placeholder={org.name}
            aria-describedby="su-name-hint"
            onChange={(e) => setTyped(e.target.value)}
          />
          <span className="es-hint" id="su-name-hint">
            Con el nombre escrito se activa el botón Suspender.
          </span>
        </div>
      </form>
    </EsDialog>
  );
}
