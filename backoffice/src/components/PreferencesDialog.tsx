import { useState } from "react";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import { searchSummary } from "../consumers/filters";
import type { Preferences, SearchPreferences, ThemePreference } from "../types";
import { EsDialog, EsSegmented } from "./es";

const themes: { key: ThemePreference; label: string }[] = [
  { key: "system", label: "Sistema" },
  { key: "light", label: "Claro" },
  { key: "dark", label: "Oscuro" },
];

const searchScopes: { key: keyof SearchPreferences; label: string }[] = [
  { key: "organizations", label: "Organizaciones" },
  { key: "people", label: "Personas" },
  { key: "invoices", label: "Facturas" },
];

export function PreferencesDialog({ onClose }: { onClose: () => void }) {
  const { preferences } = useBackoffice();
  const [editing, setEditing] = useState(false);
  const [error, setError] = useState("");
  // Si el servidor lo rechaza, el consumer ya devuelve la preferencia anterior: aquí solo se avisa.
  const save = (change: Partial<Preferences>) =>
    backofficeConsumer.updatePreferences(change).then(
      () => setError(""),
      (e) => setError(e instanceof Error ? e.message : "No se ha podido guardar la preferencia."),
    );
  return (
    <EsDialog
      title="Preferencias"
      onClose={onClose}
      footer={
        <button
          className="es-btn es-btn--primary"
          type="button"
          onClick={onClose}
        >
          Cerrar
        </button>
      }
    >
      <div className="es-field">
        <span className="es-label" id="pref-theme">
          Apariencia
        </span>
        <EsSegmented
          name="pref-theme"
          labelledBy="pref-theme"
          style={{ alignSelf: "flex-start" }}
          options={themes.map((theme) => ({ value: theme.key, label: theme.label }))}
          value={preferences.theme}
          onChange={(theme) => void save({ theme })}
        />
      </div>
      {error && (
        <span className="es-hint es-hint--error" role="alert">
          {error}
        </span>
      )}
      <div className="bo-pref-group">
        <div className="bo-pref-head">
          <span className="es-label" id="pref-search">
            Sugerencias del buscador
          </span>
          <button
            className="es-btn es-btn--ghost es-btn--sm"
            type="button"
            aria-expanded={editing}
            aria-controls={editing ? "pref-search-options" : undefined}
            aria-describedby="pref-search"
            onClick={() => setEditing(!editing)}
          >
            {editing ? "Listo" : "Editar"}
          </button>
        </div>
        {/* Región de estado siempre montada: anuncia el alcance al marcar o desmarcar */}
        <span className="es-hint" id="pref-search-hint" role="status">
          {searchSummary(preferences.search)}
        </span>
        {editing && (
          <div
            className="bo-pref-options"
            id="pref-search-options"
            role="group"
            aria-labelledby="pref-search"
            aria-describedby="pref-search-hint"
          >
            {searchScopes.map((scope) => (
              <label key={scope.key} className="es-check">
                <input
                  className="es-check__box"
                  type="checkbox"
                  checked={preferences.search[scope.key]}
                  onChange={(e) =>
                    void save({
                      search: {
                        ...preferences.search,
                        [scope.key]: e.target.checked,
                      },
                    })
                  }
                />
                <span>{scope.label}</span>
              </label>
            ))}
          </div>
        )}
      </div>
    </EsDialog>
  );
}
