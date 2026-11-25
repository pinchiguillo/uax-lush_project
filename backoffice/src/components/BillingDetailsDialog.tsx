import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import {
  BILLING_FIELDS,
  BillingFieldError,
  cleanBillingDetails,
  normalizeCif,
  validateBillingDetails,
} from "../consumers/organizationForm";
import type { BillingErrors } from "../consumers/organizationForm";
import type { BillingDetails, BillingField, OrganizationRecord } from "../types";
import { EsDialog, EsOrgContext } from "./es";
import { EsIcon } from "./icons";

const FIELD_IDS: Record<BillingField, string> = {
  legalName: "bd-legal-name",
  cif: "bd-cif",
  address: "bd-address",
  postalCode: "bd-postal-code",
  city: "bd-city",
  province: "bd-province",
  email: "bd-email",
  paymentMethod: "bd-payment",
};

export function BillingDetailsDialog({
  org,
  onClose,
  onSaved,
}: {
  org: OrganizationRecord;
  onClose: () => void;
  onSaved: (organization: OrganizationRecord) => void;
}) {
  const { organizationCatalog: catalog } = useBackoffice();
  const [values, setValues] = useState<BillingDetails>(org.billingDetails);
  const [errors, setErrors] = useState<BillingErrors>({});
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);
  const focusPending = useRef(false);

  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    const first = BILLING_FIELDS.find((key) => errors[key]);
    if (first) document.getElementById(FIELD_IDS[first])?.focus();
  }, [errors]);

  const set = (key: BillingField, value: string) => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!current[key]) return current;
      const rest = { ...current };
      delete rest[key];
      return rest;
    });
  };

  const fail = (found: BillingErrors) => {
    focusPending.current = true;
    setErrors(found);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setFailure("");
    const found = validateBillingDetails(values, catalog);
    if (Object.keys(found).length) return fail(found);
    const clean = cleanBillingDetails(values);
    if (BILLING_FIELDS.every((key) => clean[key] === org.billingDetails[key]))
      return onClose();
    setSaving(true);
    try {
      onSaved(await backofficeConsumer.updateBillingDetails(org.id, values));
    } catch (error) {
      setSaving(false);
      if (error instanceof BillingFieldError) fail(error.errors);
      else
        setFailure(
          error instanceof Error
            ? error.message
            : "No se han podido guardar los datos de facturación.",
        );
    }
  };

  const field = (key: BillingField) => ({
    id: FIELD_IDS[key],
    "aria-invalid": Boolean(errors[key]),
    "aria-describedby": errors[key] ? `${FIELD_IDS[key]}-error` : undefined,
  });
  const inputClass = (key: BillingField) =>
    `es-input${errors[key] ? " es-input--error" : ""}`;
  const fieldError = (key: BillingField) =>
    errors[key] && (
      <span className="es-hint es-hint--error" id={`${FIELD_IDS[key]}-error`}>
        <EsIcon name="alert" size="sm" />
        {errors[key]}
      </span>
    );
  const text = (
    key: BillingField,
    label: string,
    extra: { placeholder?: string; type?: string; mono?: boolean; maxLength?: number } = {},
  ) => (
    <div className="es-field">
      <label className="es-label" htmlFor={FIELD_IDS[key]}>
        {label}
      </label>
      <input
        className={inputClass(key)}
        type={extra.type ?? "text"}
        autoComplete="off"
        spellCheck={false}
        maxLength={extra.maxLength}
        value={values[key]}
        onChange={(e) =>
          set(key, key === "cif" ? normalizeCif(e.target.value) : e.target.value)
        }
        placeholder={extra.placeholder}
        style={extra.mono ? { fontFamily: "var(--font-mono)" } : undefined}
        {...field(key)}
      />
      {fieldError(key)}
    </div>
  );

  return (
    <EsDialog
      title="Datos de facturación"
      describedBy="bd-desc"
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
            form="bd-form"
            disabled={saving}
          >
            Guardar datos
          </button>
        </>
      }
    >
      <form id="bd-form" className="ao-form" noValidate onSubmit={submit}>
        <EsOrgContext name={org.name} code={org.code} />
        <p id="bd-desc" style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
          Todos los campos son obligatorios. El cambio queda en Auditoría.
        </p>

        {failure && (
          <div className="es-alert es-alert--danger" role="alert">
            <EsIcon name="alert" />
            <div className="es-alert__body">
              <span className="es-alert__title">No se ha guardado</span>
              <span className="es-alert__text">{failure}</span>
            </div>
          </div>
        )}

        {text("legalName", "Razón social", { placeholder: "Nombre completo y forma jurídica" })}
        {text("cif", "CIF", { placeholder: "B12345678", mono: true, maxLength: 12 })}
        {text("address", "Dirección fiscal", { placeholder: "Calle y número" })}
        <div className="ao-row">
          {text("postalCode", "Código postal", { placeholder: "28001", maxLength: 5 })}
          {text("city", "Ciudad")}
        </div>
        <div className="es-field">
          <label className="es-label" htmlFor={FIELD_IDS.province}>
            Provincia
          </label>
          <select
            className={`es-select${errors.province ? " es-input--error" : ""}`}
            value={values.province}
            onChange={(e) => set("province", e.target.value)}
            {...field("province")}
          >
            <option value="">Elige una</option>
            {catalog.provinces.map((p) => (
              <option key={p}>{p}</option>
            ))}
          </select>
          {fieldError("province")}
        </div>
        {text("email", "Correo de facturación", { type: "email", placeholder: "facturas@empresa.es" })}
        {text("paymentMethod", "Forma de pago", { placeholder: "Tarjeta acabada en 4242" })}
      </form>
    </EsDialog>
  );
}
