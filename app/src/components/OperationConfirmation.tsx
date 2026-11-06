import { useState } from "react";
import { Button, Modal } from "@estiba/ui";

export function OperationConfirmation({ title, details, lines, canConfirm = true, onConfirm, onClose }: {
  title: string;
  details: { label: string; value: string }[];
  lines: { sku: string; qty: number }[];
  canConfirm?: boolean;
  onConfirm: () => Promise<unknown>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <Modal title={title} onClose={() => { if (!busy) onClose(); }}>
    <p className="muted mb-4">Revisa la operación antes de confirmar.</p>
    <dl className="space-y-3 mb-4">{details.map((detail) => <div key={detail.label} className="flex justify-between gap-4">
      <dt className="muted">{detail.label}</dt><dd>{detail.value}</dd>
    </div>)}</dl>
    <ul className="space-y-2 mb-4">{lines.map((line, index) => <li key={`${line.sku}-${index}`}>{line.sku} · {line.qty} uds</li>)}</ul>
    {!canConfirm && <p role="alert">La operación ha cambiado. Cierra este diálogo y revisa su estado actual.</p>}
    {error && <p role="alert" className="alert mb-4">{error}</p>}
    <div className="flex justify-end gap-2">
      <Button disabled={busy} onClick={onClose}>Cancelar</Button>
      <Button variant="primary" disabled={busy || !canConfirm} onClick={async () => {
        if (busy || !canConfirm) return;
        setBusy(true);
        setError("");
        try { await onConfirm(); onClose(); }
        catch (error) { setError(error instanceof Error ? error.message : "No se pudo confirmar la operación."); }
        finally { setBusy(false); }
      }}>{busy ? "Confirmando…" : "Confirmar"}</Button>
    </div>
  </Modal>;
}
