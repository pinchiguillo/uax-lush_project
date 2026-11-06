import { useState } from "react";
import { backofficeConsumer, useBackoffice } from "../consumers/backoffice";
import { searchSummary } from "../consumers/filters";
import type { SearchPreferences, ThemePreference } from "../types";
import { EsDialog } from "./es";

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
        <div
          className="es-seg"
          role="group"
          aria-labelledby="pref-theme"
          style={{ alignSelf: "flex-start" }}
        >
          {themes.map((theme) => (
            <button
              key={theme.key}
              className={`es-seg__btn ${preferences.theme === theme.key ? "is-active" : ""}`.trim()}
              type="button"
              aria-pressed={preferences.theme === theme.key}
              onClick={() =>
                backofficeConsumer.updatePreferences({ theme: theme.key })
              }
            >
              {theme.label}
            </button>
          ))}
        </div>
      </div>
      <div className="bo-pref-group">
        <div className="bo-pref-head">
          <span className="es-label" id="pref-search">
            Sugerencias del buscador
          </span>
          <button
            className="es-btn es-btn--ghost es-btn--sm"
            type="button"
            aria-expanded={editing}
            aria-controls="pref-search-options"
            onClick={() => setEditing(!editing)}
          >
            {editing ? "Listo" : "Editar"}
          </button>
        </div>
        <span className="es-hint">{searchSummary(preferences.search)}</span>
        {editing && (
          <div
            className="bo-pref-options"
            id="pref-search-options"
            role="group"
            aria-labelledby="pref-search"
          >
            {searchScopes.map((scope) => (
              <label key={scope.key} className="es-check">
                <input
                  className="es-check__box"
                  type="checkbox"
                  checked={preferences.search[scope.key]}
                  onChange={(e) =>
                    backofficeConsumer.updatePreferences({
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
