import { useState } from "react";
import { IMAGE_TYPES, validateImage } from "./imageRules";

export function ImageUpload({ label, onUpload }: { label: string; onUpload: (file: File) => Promise<void> }) {
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  return <div className="form-field">
    <label>{label}
      <input type="file" accept={IMAGE_TYPES} disabled={busy} onChange={async (event) => {
        const input = event.currentTarget;
        const file = input.files?.[0];
        if (!file) return;
        const invalid = validateImage(file);
        setError(invalid);
        if (invalid) { input.value = ""; return; }
        setBusy(true);
        try { await onUpload(file); } catch (e) { setError(e instanceof Error ? e.message : "No se ha podido subir la imagen."); } finally { setBusy(false); input.value = ""; }
      }} />
    </label>
    {error && <small role="alert">{error}</small>}
  </div>;
}
