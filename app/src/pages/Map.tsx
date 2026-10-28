import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Badge,
  Button,
  Icon,
  PageHeader,
  Panel,
  SearchInput,
} from "@estiba/ui";
export function WarehouseMap() {
  const [params] = useSearchParams(),
    [selected, setSelected] = useState(params.get("location") || "03-12-C"),
    [mode, setMode] = useState("occupancy"),
    [q, setQ] = useState(""),
    [zoom, setZoom] = useState(1),
    [blocked, setBlocked] = useState(false),
    [message, setMessage] = useState("");
  const color = (a: number, b: number) =>
    mode === "abc"
      ? ["var(--success-soft)", "var(--primary-soft)", "var(--warning-soft)"][
          (a + b) % 3
        ]
      : mode === "alerts"
        ? (a + b) % 9 === 0
          ? "var(--warning-solid)"
          : "var(--bg-muted)"
        : [
            "var(--occ-low)",
            "var(--occ-mid)",
            "var(--occ-high)",
            "var(--occ-full)",
          ][(a * 3 + b) % 4];
  return (
    <>
      <PageHeader
        title="Mapa del almacén"
        subtitle="MAD-01 · Coslada · 4.200 ubicaciones en 6 zonas, ocupación del 86 %"
      >
        <Button
          icon="download"
          onClick={() =>
            setMessage(
              "La impresión de etiquetas necesita el formato de etiqueta y los datos de ubicación de la API.",
            )
          }
        >
          Imprimir etiquetas
        </Button>
        <Button
          onClick={() =>
            setMessage(
              "La edición de distribución necesita el modelo de geometría del almacén y autorización de responsable.",
            )
          }
        >
          Editar distribución
        </Button>
      </PageHeader>
      {message && (
        <p className="alert mb-4" role="status">
          {message}
        </p>
      )}
      <div className="detail-layout">
        <Panel
          title="Planta"
          action={
            <div className="flex items-center gap-2">
              <Button
                aria-label="Alejar"
                onClick={() => setZoom(Math.max(0.5, zoom - 0.1))}
              >
                <Icon name="zoomOut" />
              </Button>
              <span>{Math.round(zoom * 100)} %</span>
              <Button
                aria-label="Acercar"
                onClick={() => setZoom(Math.min(2, zoom + 0.1))}
              >
                <Icon name="zoomIn" />
              </Button>
            </div>
          }
        >
          <div className="toolbar">
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Buscar ubicación, p. ej. 03-12-C"
            />
            <select
              aria-label="Colorear por"
              value={mode}
              onChange={(e) => setMode(e.target.value)}
            >
              <option value="occupancy">Ocupación</option>
              <option value="abc">Rotación ABC</option>
              <option value="alerts">Alertas</option>
            </select>
          </div>
          <div className="floor-scroll">
            <div className="floorplan" style={{ width: `${680 * zoom}px` }}>
              <div className="dock-row">
                {["M-E1", "M-E2", "M-E3", "M-E4", "M-E5"].map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
              <div className="floor-reception">
                <span>
                  Recepción <strong>56 %</strong>
                </span>
                <span>
                  Control de calidad <strong>25 %</strong>
                </span>
              </div>
              <div className="floor-storage">
                <div>
                  <h3>
                    Almacenaje{" "}
                    <small className="muted">pasillos 01–08, 88 %</small>
                  </h3>
                  <div className="aisles">
                    {Array.from({ length: 8 }, (_, a) => (
                      <div key={a}>
                        <span className="aisle-label">
                          {String(a + 1).padStart(2, "0")}
                        </span>
                        <div className="rack">
                          {Array.from({ length: 20 }, (_, b) => {
                            const code = `${String(a + 1).padStart(2, "0")}-${String(b + 1).padStart(2, "0")}-C`;
                            return (
                              <button
                                key={b}
                                title={code}
                                aria-label={`Ubicación ${code}`}
                                aria-pressed={selected === code}
                                className={`${selected === code ? "selected" : ""} ${q && !code.toLowerCase().includes(q.toLowerCase()) ? "opacity-25" : ""}`}
                                style={{ background: color(a, b) }}
                                onClick={() => setSelected(code)}
                              />
                            );
                          })}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="cold-zone">
                  <h3>Frío</h3>
                  <p>66 %</p>
                  <span>F1</span>
                </div>
              </div>
              <div className="floor-picking">
                <h3>
                  Picking <small>79 %</small>
                </h3>
                {Array.from({ length: 6 }, (_, n) => (
                  <div key={n} className="picking-row">
                    <span>PK-0{n + 1}</span>
                    {Array.from({ length: 12 }, (_, b) => (
                      <button
                        key={b}
                        title={`PK-0${n + 1}-${b + 1}`}
                        aria-label={`Picking ${n + 1}, posición ${b + 1}`}
                        style={{ background: color(n, b) }}
                        onClick={() =>
                          setSelected(
                            `PK-0${n + 1}-${String(b + 1).padStart(2, "0")}`,
                          )
                        }
                      />
                    ))}
                  </div>
                ))}
              </div>
              <div className="floor-expedition">
                Expedición <strong>45 %</strong>
              </div>
              <div className="dock-row">
                {["M-S1", "M-S2", "M-S3", "M-S4"].map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
            </div>
          </div>
          <div className="map-legend">
            {(mode === "occupancy"
              ? ["Vacía", "1–49 %", "50–84 %", "85–99 %", "Llena", "Bloqueada"]
              : mode === "abc"
                ? ["A, alta rotación", "B, rotación media", "C, baja rotación"]
                : ["Sin alertas", "Caduca en 30 días"]
            ).map((s, i) => (
              <span key={s}>
                <i
                  style={{
                    background:
                      mode === "occupancy"
                        ? [
                            "var(--occ-empty)",
                            "var(--occ-low)",
                            "var(--occ-mid)",
                            "var(--occ-high)",
                            "var(--occ-full)",
                            "var(--occ-blocked)",
                          ][i]
                        : color(0, i),
                  }}
                />
                {s}
              </span>
            ))}
          </div>
        </Panel>
        <div>
          <Panel title={selected}>
            <div className="p-5">
              <Badge tone={blocked ? "danger" : "primary"}>
                {blocked ? "Bloqueada en esta vista previa" : "Almacenaje"}
              </Badge>
              <h3 className="mt-6 mb-3">Alzado de la estantería</h3>
              <div className="rack-elevation">
                {["D", "C", "B", "A"].map((level, i) => (
                  <div key={level}>
                    <span>{level}</span>
                    {[10, 11, 12, 13].map((n) => (
                      <button
                        key={n}
                        aria-label={`Nivel ${level}, módulo ${n}`}
                        style={{ background: color(i, n) }}
                        onClick={() => setSelected(`03-${n}-${level}`)}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                ))}
              </div>
              <h3 className="mt-6">Caja cartón doble canal 60×40×40</h3>
              <p className="font-mono muted mt-2">CJ-6040-DC · 200 uds</p>
              <dl className="mt-6 space-y-4">
                <div className="flex justify-between">
                  <dt className="muted">Volumen ocupado</dt>
                  <dd>68 %</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="muted">Peso</dt>
                  <dd>180 kg</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="muted">Último movimiento</dt>
                  <dd>Hoy, 08:12</dd>
                </div>
              </dl>
              <Button
                className="mt-6 w-full"
                onClick={() => setBlocked(!blocked)}
              >
                {blocked ? "Desbloquear en la demo" : "Bloquear en la demo"}
              </Button>
              <small className="muted block mt-3">
                Plano y contenido de ejemplo. La selección cambia la ubicación;
                el contenido detallado es ilustrativo.
              </small>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
