import { useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router-dom";
import { EsDialog, EsEmpty, EsOrgContext, EsSegmented } from "../components/es";
import { EsIcon } from "../components/icons";
import { useBackoffice } from "../consumers/backoffice";
import { OrganizationDetail } from "./OrganizationDetail";

export function SupportSetup() {
  const { id = "" } = useParams();
  const navigate = useNavigate();
  const state = useBackoffice();
  const org = state.organizations.find((o) => o.id === id);
  const supportPeople = state.organizationProfiles[id]?.supportPeople ?? [];
  const setup = state.support.setup[id] ?? state.support.setupDefault;
  const pinned = (state.orgNotesById[id] ?? []).find((n) => n.pinned);
  const [person, setPerson] = useState(supportPeople[0] ?? "");
  const [reason, setReason] = useState(setup.reason);
  const [minutes, setMinutes] = useState(setup.minutes);
  const back = `/organizations/${id}`;
  const empty = reason.trim() === "";
  // El error solo se muestra tras interactuar (salir del campo o intentar entrar).
  const [touched, setTouched] = useState(false);
  const showError = empty && touched;
  const reasonRef = useRef<HTMLInputElement>(null);
  const [h, m] = state.support.session.startedAt.split(":").map(Number);
  const endAt = (h * 60 + m + minutes) % 1440;
  const end = `${String(Math.floor(endAt / 60)).padStart(2, "0")}:${String(endAt % 60).padStart(2, "0")}`;

  if (!org) return <OrganizationDetail />;

  return (
    <>
      <div className="page-support-setup" style={{ height: "calc(100vh - 56px)", overflow: "hidden" }}>
        <OrganizationDetail />
      </div>
      <EsDialog
        title="Entrar como soporte"
        describedBy="ec-desc"
        onClose={() => navigate(back, { state: { returnFocus: true } })}
        footer={
          <>
            <Link
              className="es-btn es-btn--ghost"
              to={back}
              state={{ returnFocus: true }}
            >
              Cancelar
            </Link>
            {supportPeople.length > 0 &&
              (empty ? (
                <button
                  className="es-btn es-btn--primary"
                  type="button"
                  aria-disabled="true"
                  aria-describedby="ec-motivo-hint"
                  onClick={() => {
                    setTouched(true);
                    reasonRef.current?.focus();
                  }}
                >
                  <EsIcon name="eye" />
                  Entrar en solo lectura
                </button>
              ) : (
                <Link
                  className="es-btn es-btn--primary"
                  to="/support-preview"
                  state={{
                    person: person.split(",")[0],
                    minutes,
                    orgId: id,
                  }}
                >
                  <EsIcon name="eye" />
                  Entrar en solo lectura
                </Link>
              ))}
          </>
        }
      >
        <p id="ec-desc" style={{ margin: 0, fontSize: 14, lineHeight: "20px" }}>
          Verás Estiba como la ve la persona que elijas, con sus mismos
          permisos. Al terminar vuelves a esta ficha.
        </p>

        <EsOrgContext name={org.name} code={org.code} />

        {supportPeople.length === 0 ? (
          <EsEmpty
            icon="people"
            title="Sin personas para ver"
            text="Esta organización no tiene personas con las que entrar como soporte."
          />
        ) : (
          <>
            {pinned && (
              <div className="es-alert">
                <EsIcon name="pin" />
                <div className="es-alert__body">
                  <span className="es-alert__title">
                    Nota fijada de {pinned.author}
                  </span>
                  <span className="es-alert__text">{pinned.text}</span>
                </div>
              </div>
            )}

            <div className="es-field">
              <label className="es-label" htmlFor="ec-como">
                Ver la aplicación como
              </label>
              <select
                className="es-select"
                id="ec-como"
                aria-describedby="ec-como-hint"
                value={person}
                onChange={(e) => setPerson(e.target.value)}
              >
                {supportPeople.map((p) => (
                  <option key={p}>{p}</option>
                ))}
              </select>
              <span className="es-hint" id="ec-como-hint">
                Elige a quien ha pedido ayuda para ver justo lo que ve.
              </span>
            </div>

            <div className="es-field">
              <label className="es-label" htmlFor="ec-motivo">
                Motivo <span className="es-label__opt">(obligatorio)</span>
              </label>
              <input
                ref={reasonRef}
                className={`es-input${showError ? " es-input--error" : ""}`}
                id="ec-motivo"
                type="text"
                value={reason}
                onChange={(e) => setReason(e.target.value)}
                onBlur={() => setTouched(true)}
                required
                aria-invalid={showError}
                aria-describedby={
                  showError ? "ec-motivo-hint ec-motivo-error" : "ec-motivo-hint"
                }
                placeholder="Número de ticket y una frase"
              />
              <span className="es-hint" id="ec-motivo-hint">
                Número de ticket y una frase. Queda en Auditoría y en el
                registro de actividad de {org.name.split(" ")[0]}.
              </span>
              {showError && (
                <span className="es-hint es-hint--error" id="ec-motivo-error">
                  <EsIcon name="alert" size="sm" />
                  Escribe el motivo para poder entrar.
                </span>
              )}
            </div>

            <div className="es-field">
              <span className="es-label" id="ec-dur">
                Duración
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
                  name="ec-dur"
                  labelledBy="ec-dur"
                  options={setup.durations.map((d) => ({
                    value: d.minutes,
                    label: d.label,
                  }))}
                  value={minutes}
                  onChange={setMinutes}
                />
                <span
                  className="body-sm"
                  style={{ color: "var(--ink-tertiary)" }}
                  role="status"
                  aria-atomic="true"
                >
                  Se cierra sola a las {end}.
                </span>
              </div>
            </div>

            <div
              style={{
                display: "flex",
                flexDirection: "column",
                gap: 6,
                paddingTop: 12,
                borderTop: "1px solid var(--line)",
              }}
            >
              <label className="es-check es-check--disabled">
                <input
                  className="es-check__box"
                  type="checkbox"
                  disabled
                  aria-describedby="ec-cambios-hint"
                />
                <span style={{ fontSize: 14, fontWeight: 600 }}>
                  Permitir cambios durante la sesión
                </span>
              </label>
              <span
                className="es-hint"
                id="ec-cambios-hint"
                style={{ display: "block" }}
              >
                Necesitas el permiso Soporte avanzado o que te lo autorice
                alguien que lo tenga.
              </span>
            </div>
          </>
        )}
      </EsDialog>
    </>
  );
}
