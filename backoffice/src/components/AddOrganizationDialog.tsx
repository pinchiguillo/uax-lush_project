import { useEffect, useRef, useState } from "react";
import type { FormEvent } from "react";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import {
  FIELD_ORDER,
  OrganizationFieldError,
  normalizeCif,
  validateOrganization,
} from "../consumers/organizationForm";
import type { OrganizationErrors } from "../consumers/organizationForm";
import type {
  NewOrganizationField,
  NewOrganizationInput,
  NewOrganizationStart,
  OrganizationRecord,
} from "../types";
import { EsDialog, EsSegmented } from "./es";
import { planTerms } from "./helpers";
import { EsIcon } from "./icons";

const FIELD_IDS: Record<NewOrganizationField, string> = {
  name: "ao-name",
  cif: "ao-cif",
  province: "ao-province",
  plan: "ao-plan",
  start: "ao-start",
  owner: "ao-owner",
  adminName: "ao-admin-name",
  adminEmail: "ao-admin-email",
};

const STARTS: NewOrganizationStart[] = ["En prueba", "Activa"];

export function AddOrganizationDialog({
  onClose,
  onCreated,
}: {
  onClose: () => void;
  onCreated: (organization: OrganizationRecord) => void;
}) {
  const { accountManagers, organizationCatalog: catalog } = useBackoffice();
  const managers = accountManagers.map((m) => m.name);
  const [values, setValues] = useState<NewOrganizationInput>({
    name: "",
    cif: "",
    province: "",
    plan: catalog.plans[0].name,
    start: "En prueba",
    owner: "",
    adminName: "",
    adminEmail: "",
  });
  const [errors, setErrors] = useState<OrganizationErrors>({});
  const [failure, setFailure] = useState("");
  const [saving, setSaving] = useState(false);
  const focusPending = useRef(false);

  useEffect(() => {
    if (!focusPending.current) return;
    focusPending.current = false;
    const first = FIELD_ORDER.find((key) => errors[key]);
    if (!first) return;
    const target = document.getElementById(FIELD_IDS[first]);
    (target?.matches("button, input, select")
      ? target
      : (target?.querySelector<HTMLElement>("input:checked") ??
        target?.querySelector<HTMLElement>("input"))
    )?.focus();
  }, [errors]);

  const plan = catalog.plans.find((p) => p.name === values.plan)!;

  const set = <K extends keyof NewOrganizationInput>(
    key: K,
    value: NewOrganizationInput[K],
  ) => {
    setValues((current) => ({ ...current, [key]: value }));
    setErrors((current) => {
      if (!current[key]) return current;
      const rest = { ...current };
      delete rest[key];
      return rest;
    });
  };

  const fail = (found: OrganizationErrors) => {
    focusPending.current = true;
    setErrors(found);
  };

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (saving) return;
    setFailure("");
    const found = validateOrganization(values, catalog, managers);
    if (Object.keys(found).length) return fail(found);
    setSaving(true);
    try {
      onCreated(await backofficeConsumer.createOrganization(values));
    } catch (error) {
      setSaving(false);
      if (error instanceof OrganizationFieldError) fail(error.errors);
      else
        setFailure(
          error instanceof Error ? error.message : "No se ha podido añadir la organización.",
        );
    }
  };

  const field = (key: NewOrganizationField, note?: string) => ({
    id: FIELD_IDS[key],
    "aria-invalid": Boolean(errors[key]),
    "aria-required": true,
    "aria-describedby":
      [note, errors[key] && `${FIELD_IDS[key]}-error`]
        .filter(Boolean)
        .join(" ") || undefined,
  });
  const inputClass = (key: NewOrganizationField) =>
    `es-input${errors[key] ? " es-input--error" : ""}`;
  const fieldError = (key: NewOrganizationField) =>
    errors[key] && (
      <span className="es-hint es-hint--error" id={`${FIELD_IDS[key]}-error`}>
        <EsIcon name="alert" size="sm" />
        {errors[key]}
      </span>
    );

  return (
    <EsDialog
      title="Añadir organización"
      describedBy="ao-desc"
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
            form="ao-form"
            aria-disabled={saving || undefined}
          >
            <EsIcon name="plus" />
            Añadir organización
          </button>
        </>
      }
    >
      <form
        id="ao-form"
        className="ao-form"
        noValidate
        aria-busy={saving}
        onSubmit={submit}
      >
        {/* Siempre montada para que el cambio de texto se anuncie. */}
        <div className="es-sr-only" role="status">
          {saving ? "Guardando…" : ""}
        </div>
        <p id="ao-desc" style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
          Da de alta a un cliente con su plan y su administrador. Todos los campos son
          obligatorios.
        </p>

        {failure && (
          <div className="es-alert es-alert--danger" role="alert">
            <EsIcon name="alert" />
            <div className="es-alert__body">
              <span className="es-alert__title">No se ha añadido</span>
              <span className="es-alert__text">{failure}</span>
            </div>
          </div>
        )}

        <div className="es-field">
          <label className="es-label" htmlFor="ao-name">
            Nombre de la organización
          </label>
          <input
            className={inputClass("name")}
            type="text"
            autoComplete="off"
            value={values.name}
            onChange={(e) => set("name", e.target.value)}
            placeholder="Nombre comercial"
            {...field("name")}
          />
          {fieldError("name")}
        </div>

        <div className="ao-row">
          <div className="es-field">
            <label className="es-label" htmlFor="ao-cif">
              CIF
            </label>
            <input
              className={inputClass("cif")}
              type="text"
              autoComplete="off"
              spellCheck={false}
              maxLength={12}
              value={values.cif}
              onChange={(e) => set("cif", normalizeCif(e.target.value))}
              placeholder="B12345678"
              style={{ fontFamily: "var(--font-mono)" }}
              {...field("cif")}
            />
            {fieldError("cif")}
          </div>
          <div className="es-field">
            <label className="es-label" htmlFor="ao-province">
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
        </div>

        <div className="es-field">
          <span className="es-label" id="ao-plan-label">
            Plan
          </span>
          <EsSegmented
            name="ao-plan"
            id="ao-plan"
            labelledBy="ao-plan-label"
            describedBy={`ao-plan-hint${errors.plan ? " ao-plan-error" : ""}`}
            invalid={Boolean(errors.plan)}
            style={{ alignSelf: "flex-start" }}
            options={catalog.plans.map((p) => ({ value: p.name, label: p.name }))}
            value={values.plan}
            onChange={(name) => set("plan", name)}
          />
          {/* Siempre montado y con aria-live para anunciar las condiciones al cambiar de plan. */}
          <span className="es-hint" id="ao-plan-hint" aria-live="polite">
            {planTerms(plan)}
          </span>
          {fieldError("plan")}
        </div>

        <div className="es-field">
          <span className="es-label" id="ao-start-label">
            Cómo empieza
          </span>
          <div
            style={{
              display: "flex",
              flexWrap: "wrap",
              alignItems: "center",
              gap: "8px 12px",
            }}
          >
            <EsSegmented
              name="ao-start"
              id="ao-start"
              labelledBy="ao-start-label"
              describedBy={`ao-start-hint${errors.start ? " ao-start-error" : ""}`}
              invalid={Boolean(errors.start)}
              options={STARTS.map((s) => ({ value: s, label: s }))}
              value={values.start}
              onChange={(s) => set("start", s)}
            />
            <span
              className="body-sm"
              id="ao-start-hint"
              aria-live="polite"
              style={{ color: "var(--ink-tertiary)" }}
            >
              {values.start === "En prueba"
                ? `Prueba hasta el ${catalog.trialEnds}.`
                : "Sin periodo de prueba."}
            </span>
          </div>
          {fieldError("start")}
        </div>

        <div className="es-field">
          <label className="es-label" htmlFor="ao-owner">
            Gestor de cuenta
          </label>
          <select
            className={`es-select${errors.owner ? " es-input--error" : ""}`}
            value={values.owner}
            onChange={(e) => set("owner", e.target.value)}
            {...field("owner")}
          >
            <option value="">Elige un gestor</option>
            {managers.map((m) => (
              <option key={m}>{m}</option>
            ))}
          </select>
          {fieldError("owner")}
        </div>

        <div
          role="group"
          aria-labelledby="ao-admin-title"
          aria-describedby="ao-admin-hint"
          style={{
            display: "flex",
            flexDirection: "column",
            gap: 12,
            paddingTop: 12,
            borderTop: "1px solid var(--line)",
          }}
        >
          <div style={{ display: "flex", flexDirection: "column", gap: 2 }}>
            <span
              id="ao-admin-title"
              style={{ fontSize: 14, fontWeight: 600, color: "var(--ink)" }}
            >
              Administrador
            </span>
            <span className="es-hint" id="ao-admin-hint">
              Primera persona de la cuenta. Se le invitará cuando se conecte el
              correo.
            </span>
          </div>
          <div className="ao-row">
            <div className="es-field">
              <label className="es-label" htmlFor="ao-admin-name">
                Nombre
              </label>
              <input
                className={inputClass("adminName")}
                type="text"
                autoComplete="off"
                value={values.adminName}
                onChange={(e) => set("adminName", e.target.value)}
                placeholder="Nombre y apellidos"
                {...field("adminName")}
              />
              {fieldError("adminName")}
            </div>
            <div className="es-field">
              <label className="es-label" htmlFor="ao-admin-email">
                Correo
              </label>
              <input
                className={inputClass("adminEmail")}
                type="email"
                autoComplete="off"
                value={values.adminEmail}
                onChange={(e) => set("adminEmail", e.target.value)}
                placeholder="nombre@empresa.es"
                {...field("adminEmail")}
              />
              {fieldError("adminEmail")}
            </div>
          </div>
        </div>
      </form>
    </EsDialog>
  );
}
