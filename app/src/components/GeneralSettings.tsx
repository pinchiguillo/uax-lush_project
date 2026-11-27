import { useState } from "react";
import { Badge, Button, Panel } from "../ui";
import { sessionConsumer, useSession } from "../consumers/sessions";
import { ImageUpload } from "./ImageUpload";
import {
  canManageGeneralSettings, LegalValidationError, useWarehouse, warehouseConsumer,
} from "../consumers/warehouse";
import type { FieldErrors, GeneralSettings as Settings } from "../consumers/warehouse";

export function GeneralSettings() {
  const state = useWarehouse();
  const auth = useSession();
  if (!canManageGeneralSettings(state, auth)) return <Panel title="General"><p className="p-6">Solo Administración de esta organización puede consultar y gestionar sus datos fiscales.</p></Panel>;
  // Changing tenants must discard the previous organization's form and errors.
  return <GeneralSettingsForm key={state.legalProfile.organizationId} />;
}

function GeneralSettingsForm() {
  const { brand } = useSession();
  const { settings, legalProfile, legalRequirementsSpec: spec, pickingMethods } = useWarehouse();
  const [draft, setDraft] = useState<Settings>(() => ({ ...structuredClone(settings), billingEmail: legalProfile.pendingBillingEmail ?? settings.billingEmail }));
  const [version, setVersion] = useState(legalProfile.version);
  const [errors, setErrors] = useState<FieldErrors>({});
  const [requestErrors, setRequestErrors] = useState<FieldErrors>({});
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);
  const [requestKind, setRequestKind] = useState<"identity" | "privacy" | null>(null);
  const [proposeIdentity, setProposeIdentity] = useState(true);
  const [identity, setIdentity] = useState({ legalName: settings.legalName, taxId: settings.taxId });
  const [reason, setReason] = useState("");
  const stale = version !== legalProfile.version;

  const get = (key: string) => key.startsWith("fiscalAddress.")
    ? draft.fiscalAddress[key.split(".")[1] as keyof Settings["fiscalAddress"]]
    : String(draft[key as keyof Settings]);
  const update = (key: string, value: string) => {
    setDraft((current) => key.startsWith("fiscalAddress.")
      ? { ...current, fiscalAddress: { ...current.fiscalAddress, [key.split(".")[1]]: value } }
      : { ...current, [key]: value });
    setErrors((current) => { const next = { ...current }; delete next[key]; return next; });
    setMessage("");
  };
  const failed = (error: unknown, request = false) => {
    if (error instanceof LegalValidationError) (request ? setRequestErrors : setErrors)(error.fields);
    setMessage(error instanceof Error ? error.message : "No se ha podido guardar. Inténtalo de nuevo.");
  };

  return <div className="space-y-4">
    {message && <p role="status" className="alert">{message}</p>}
    {stale && <div role="alert" className="alert">Hay una versión más reciente. Tu borrador se conserva hasta que recargues.
      <Button disabled={busy} onClick={() => {
        setDraft({ ...structuredClone(settings), billingEmail: legalProfile.pendingBillingEmail ?? settings.billingEmail });
        setVersion(legalProfile.version); setErrors({}); setRequestErrors({}); setMessage("");
        setIdentity({ legalName: settings.legalName, taxId: settings.taxId });
      }}>Recargar configuración</Button>
    </div>}
    <Panel title="Datos fiscales y contacto" action={<Badge tone="neutral">{spec.verificationLabels[legalProfile.verification]}</Badge>}>
      <form noValidate className="p-6 max-w-2xl space-y-4" onSubmit={async (event) => {
        event.preventDefault(); setBusy(true); setErrors({}); setMessage("");
        try {
          await warehouseConsumer.saveGeneralSettings({ organizationId: legalProfile.organizationId, expectedVersion: version, settings: {
            name: draft.name, fiscalAddress: draft.fiscalAddress, billingEmail: draft.billingEmail,
            billingContactName: draft.billingContactName, privacyContactEmail: draft.privacyContactEmail,
            cutoff: draft.cutoff, picking: draft.picking,
          } });
          const saved = warehouseConsumer.getSnapshot();
          setDraft({ ...structuredClone(saved.settings), billingEmail: saved.legalProfile.pendingBillingEmail ?? saved.settings.billingEmail });
          setVersion(saved.legalProfile.version);
          setMessage(saved.legalProfile.pendingBillingEmail ? "Configuración guardada. El nuevo correo queda pendiente de confirmación; el destino vigente no cambia." : "Configuración guardada. Los cambios se aplicarán a futuras facturas.");
        } catch (error) { failed(error); } finally { setBusy(false); }
      }}>
        <p className="muted">La razón social y el NIF requieren revisión en backoffice. El domicilio fiscal es independiente de tus almacenes.</p>
        {legalProfile.legacyAddress && <p role="status" className="alert">Domicilio anterior: {legalProfile.legacyAddress}. Completa los campos separados para confirmar el domicilio fiscal.</p>}
        <fieldset disabled={busy} className="space-y-4">
          <legend className="sr-only">Datos de la organización</legend>
          {spec.fields.map((field) => {
            const id = `general-${field.key}`;
            return <div className="form-field" key={field.key}>
              <label htmlFor={id}>{field.label}{!field.required && " (opcional)"}</label>
              {field.key === "fiscalAddress.provinceCode" ? <select id={id} name={field.key} value={get(field.key)} onChange={(event) => update(field.key, event.target.value)} required={field.required} aria-invalid={!!errors[field.key]} aria-describedby={`${id}-help`}>
                <option value="">Selecciona una provincia</option>
                {spec.provinces.map((province) => <option key={province.code} value={province.code}>{province.name}</option>)}
              </select> : <input id={id} name={field.key} value={get(field.key)} onChange={(event) => update(field.key, event.target.value)} type={field.type ?? "text"} required={field.required} maxLength={field.maxLength} readOnly={field.readOnly} aria-invalid={!!errors[field.key]} aria-describedby={`${id}-help`} />}
              <small id={`${id}-help`}>{errors[field.key] ?? field.helperText}</small>
            </div>;
          })}
          <label className="form-field" htmlFor="general-cutoff">Hora de corte de expediciones
            <input id="general-cutoff" type="time" required value={draft.cutoff} onChange={(event) => update("cutoff", event.target.value)} aria-invalid={!!errors.cutoff} aria-describedby="cutoff-error" />
            <small id="cutoff-error">{errors.cutoff}</small>
          </label>
          <label className="form-field" htmlFor="general-picking">Criterio de salida de lotes
            <select id="general-picking" value={draft.picking} onChange={(event) => update("picking", event.target.value)} aria-invalid={!!errors.picking} aria-describedby="picking-error">
              {pickingMethods.map((method) => <option key={method.value} value={method.value}>{method.label}</option>)}
            </select><small id="picking-error">{errors.picking}</small>
          </label>
          <Button type="submit" variant="primary" disabled={stale}>Guardar configuración</Button>
        </fieldset>
      </form>
      <div className="p-6">
        {legalProfile.pendingBillingEmail && <p role="status">Correo vigente: {settings.billingEmail}. Pendiente de confirmación: {legalProfile.pendingBillingEmail}.</p>}
        <Button disabled={busy || stale || legalProfile.requests.some((request) => request.kind === "identity")} onClick={() => { setRequestKind("identity"); setRequestErrors({}); setReason(""); }}>Solicitar cambio fiscal</Button>
      </div>
    </Panel>
    <Panel title="Logo">
      <div className="p-6 space-y-4">
        {brand.logo ? <img src={brand.logo} alt="Logo de la organización" className="max-h-24" /> : <p className="muted">Sin logo.</p>}
        <ImageUpload label="Subir logo (PNG, JPEG o WebP, máx. 2 MB)" onUpload={sessionConsumer.uploadLogo.bind(sessionConsumer)} />
        {brand.logo && <Button disabled={busy} onClick={async () => {
          setBusy(true); setMessage("");
          try { await sessionConsumer.removeLogo(); } catch (error) { failed(error); } finally { setBusy(false); }
        }}>Quitar logo</Button>}
      </div>
    </Panel>
    <Panel title="Privacidad de las personas">
      <div className="p-6 space-y-4">
        <p>{spec.privacy.summary}</p>
        {spec.privacy.noticeUrl?.startsWith("https://") && spec.privacy.noticeVersion
          ? <a className="text-link" href={spec.privacy.noticeUrl}>Aviso de privacidad · {spec.privacy.noticeVersion}</a>
          : <p>Aviso de privacidad pendiente de publicación. Debe completarse antes del alta de personas en producción.</p>}
        <p>Canal para ejercer derechos: {settings.privacyContactEmail}.</p>
        <Button disabled={busy || stale || legalProfile.requests.some((request) => request.kind === "privacy")} onClick={() => { setRequestKind("privacy"); setRequestErrors({}); setReason(""); }}>Solicitar revisión de privacidad</Button>
      </div>
    </Panel>
    {requestKind && <Panel title={requestKind === "identity" ? "Solicitud de cambio fiscal" : "Solicitud de revisión de privacidad"}>
      <form noValidate className="p-6 space-y-4" onSubmit={async (event) => {
        event.preventDefault(); setBusy(true); setRequestErrors({}); setMessage("");
        try {
          await warehouseConsumer.requestLegalChange({ organizationId: legalProfile.organizationId, expectedVersion: version, kind: requestKind, reason, proposedIdentity: requestKind === "identity" && proposeIdentity ? identity : undefined });
          setVersion(warehouseConsumer.getSnapshot().legalProfile.version);
          setRequestKind(null); setReason("");
          setMessage("Solicitud registrada como pendiente de revisión. Los datos vigentes se mantienen.");
        } catch (error) { failed(error, true); } finally { setBusy(false); }
      }}>
        <fieldset disabled={busy} className="space-y-4">
          <legend className="sr-only">Datos de la solicitud</legend>
          {requestKind === "identity" && <>
            <label><input type="checkbox" checked={proposeIdentity} onChange={(event) => setProposeIdentity(event.target.checked)} /> Proponer una razón social y un NIF de entidad español</label>
            <p className="muted">Para un cambio de país o un tipo de identificación diferente, desmarca la opción y explica el cambio sin adjuntar documentos personales.</p>
            {proposeIdentity && spec.fields.filter((field) => field.key === "legalName" || field.key === "taxId").map((field) => <label className="form-field" key={field.key}>
              {field.label} propuesta
              <input value={identity[field.key as keyof typeof identity]} maxLength={field.maxLength} onChange={(event) => setIdentity((current) => ({ ...current, [field.key]: event.target.value }))} aria-invalid={!!requestErrors[field.key]} aria-describedby={`request-${field.key}-error`} />
              <small id={`request-${field.key}-error`}>{requestErrors[field.key]}</small>
            </label>)}
          </>}
          <label className="form-field">Motivo de la solicitud
            <textarea required maxLength={1000} value={reason} onChange={(event) => setReason(event.target.value)} aria-invalid={!!requestErrors.reason} aria-describedby="request-reason-error" />
            <small id="request-reason-error">{requestErrors.reason ?? "Explica el cambio. No incluyas datos sensibles ni copias de documentos de identidad."}</small>
          </label>
          <div className="flex gap-2"><Button type="submit" variant="primary" disabled={stale}>Registrar solicitud</Button><Button type="button" onClick={() => setRequestKind(null)}>Cancelar</Button></div>
        </fieldset>
      </form>
    </Panel>}
    {legalProfile.requests.length > 0 && <Panel title="Solicitudes pendientes"><ul className="p-6 space-y-2">{legalProfile.requests.map((request) => <li key={request.id}>{request.kind === "identity" ? "Cambio fiscal" : "Revisión de privacidad"} · Pendiente de revisión · {new Date(request.createdAt).toLocaleDateString("es-ES")}</li>)}</ul></Panel>}
  </div>;
}
