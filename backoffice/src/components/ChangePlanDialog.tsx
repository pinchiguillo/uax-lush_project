import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import {
  ChangeFieldError,
  planShortfall,
  validatePlanChange,
} from "../consumers/organizationForm";
import type { ChangeErrors } from "../consumers/organizationForm";
import type { OrganizationRecord, PlanName } from "../types";
import { EsDialog, EsOrgContext } from "./es";
import { planTerms, plural } from "./helpers";
import { EsIcon } from "./icons";

export function ChangePlanDialog({
  org,
  onClose,
  onChanged,
}: {
  org: OrganizationRecord;
  onClose: () => void;
  onChanged: (organization: OrganizationRecord) => void;
}) {
  const { organizationCatalog: catalog } = useBackoffice();
  const [plan, setPlan] = useState<PlanName>(org.plan);
  const [reason, setReason] = useState("");
  const [errors, setErrors] = useState<ChangeErrors>({});
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);
  const focusPending = useRef(false);

  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    const target = errors.plan
      ? document.querySelector<HTMLElement>('#cp-plan input[type="radio"]:checked')
      : document.getElementById("cp-reason");
    target?.focus();
  }, [errors]);

  const fail = (found: ChangeErrors) => {
    focusPending.current = true;
    setErrors(found);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setFailure("");
    const found = validatePlanChange(org, plan, reason, catalog);
    if (Object.keys(found).length) return fail(found);
    setSaving(true);
    try {
      onChanged(
        await backofficeConsumer.changeOrganizationPlan(org.id, plan, reason),
      );
    } catch (error) {
      setSaving(false);
      if (error instanceof ChangeFieldError) fail(error.errors);
      else
        setFailure(
          error instanceof Error ? error.message : "No se ha podido cambiar el plan.",
        );
    }
  };

  const clear = (key: "plan" | "reason") =>
    setErrors((current) => {
      if (!current[key]) return current;
      const rest = { ...current };
      delete rest[key];
      return rest;
    });

  return (
    <EsDialog
      title="Cambiar de plan"
      describedBy="cp-desc"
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
            form="cp-form"
            disabled={saving}
          >
            <EsIcon name="transfer" />
            Cambiar de plan
          </button>
        </>
      }
    >
      <form id="cp-form" className="ao-form" noValidate onSubmit={submit}>
        <p id="cp-desc" style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
          Ahora tiene el plan <strong>{org.plan}</strong>. Usan{" "}
          {plural(org.warehouses, "almacén", "almacenes")} y{" "}
          {plural(org.people, "persona", "personas")}.
        </p>
        <EsOrgContext name={org.name} id={org.id} />

        {failure && (
          <div className="es-alert es-alert--danger" role="alert">
            <EsIcon name="alert" />
            <div className="es-alert__body">
              <span className="es-alert__title">No se ha cambiado</span>
              <span className="es-alert__text">{failure}</span>
            </div>
          </div>
        )}

        <div className="es-field">
          <span className="es-label" id="cp-plan-label">
            Plan
          </span>
          <div
            className="co-options"
            id="cp-plan"
            role="radiogroup"
            aria-labelledby="cp-plan-label"
            aria-describedby={errors.plan ? "cp-plan-error" : undefined}
          >
            {catalog.plans.map((p) => {
              const blocked = planShortfall(org, p);
              const current = p.name === org.plan;
              return (
                <label
                  key={p.name}
                  className={`co-option${plan === p.name ? " is-selected" : ""}${blocked ? " is-disabled" : ""}`}
                >
                  <input
                    type="radio"
                    name="cp-plan"
                    value={p.name}
                    checked={plan === p.name}
                    disabled={Boolean(blocked)}
                    aria-describedby={`cp-opt-${p.name}`}
                    onChange={() => {
                      setPlan(p.name);
                      clear("plan");
                    }}
                  />
                  <span className="co-option__body">
                    <span className="co-option__title">
                      {p.name}
                      {current && <span className="es-pill">Plan actual</span>}
                    </span>
                    <span className="co-option__meta" id={`cp-opt-${p.name}`}>
                      {planTerms(p)}
                      {blocked && (
                        <span className="co-option__why">{blocked}.</span>
                      )}
                    </span>
                  </span>
                </label>
              );
            })}
          </div>
          {errors.plan && (
            <span className="es-hint es-hint--error" id="cp-plan-error">
              <EsIcon name="alert" size="sm" />
              {errors.plan}
            </span>
          )}
        </div>

        <div className="es-field">
          <label className="es-label" htmlFor="cp-reason">
            Motivo
          </label>
          <textarea
            className={`es-input${errors.reason ? " es-input--error" : ""}`}
            id="cp-reason"
            rows={3}
            style={{ height: "auto", padding: "8px 12px", resize: "vertical" }}
            value={reason}
            aria-invalid={Boolean(errors.reason)}
            aria-describedby={errors.reason ? "cp-reason-error" : "cp-reason-hint"}
            onChange={(e) => {
              setReason(e.target.value);
              clear("reason");
            }}
          />
          {errors.reason ? (
            <span className="es-hint es-hint--error" id="cp-reason-error">
              <EsIcon name="alert" size="sm" />
              {errors.reason}
            </span>
          ) : (
            <span className="es-hint" id="cp-reason-hint">
              Queda en Auditoría y en el registro de actividad de {org.name}.
            </span>
          )}
        </div>
      </form>
    </EsDialog>
  );
}
