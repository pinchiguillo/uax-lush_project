import { useWarehouse, runAction, normalizeSearch } from "../consumers/warehouse";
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
  const { items, blockedLocations, movements } = useWarehouse();
  const [params] = useSearchParams(),
    [selected, setSelected] = useState(params.get("location") || "03-12-C"),
    [mode, setMode] = useState("occupancy"),
    [q, setQ] = useState(""),
    [zoom, setZoom] = useState(1),
    [message, setMessage] = useState("");
  const warehouse =
    params.get("warehouse") === "all"
      ? "MAD-01"
      : params.get("warehouse") || "MAD-01";
  const stock = items.filter((i) => i.warehouse === warehouse);
  const contents = stock.filter((i) => i.loc === selected);
  const blocked = blockedLocations.includes(`${warehouse}:${selected}`);
  const color = (a: number, b: number) => {
    const loc = `${String(a + 1).padStart(2, "0")}-${String(b + 1).padStart(2, "0")}-C`;
    const at = stock.filter((i) => i.loc === loc);
    if (blockedLocations.includes(`${warehouse}:${loc}`))
      return "var(--occ-blocked)";
    if (mode === "abc")
      return ["var(--success-soft)", "var(--primary-soft)", "var(--warning-soft)"][
        (a + b) % 3
      ];
    if (!at.length) return "var(--occ-empty)";
    if (mode === "alerts")
      return at.some((i) => i.disp < i.min)
        ? "var(--warning-solid)"
        : "var(--bg-muted)";
    return at.some((i) => i.disp > 0) ? "var(--occ-mid)" : "var(--occ-empty)";
  };
  return (
    <>
      <PageHeader
        title="Mapa del almacén"
        subtitle={`${warehouse} · Ubicaciones y existencias`}
      >
        <Button icon="download" onClick={() => window.print()}>
          Imprimir etiquetas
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
                                className={`${selected === code ? "selected" : ""} ${q && !normalizeSearch(code).includes(normalizeSearch(q)) ? "opacity-25" : ""}`}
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
                {blocked ? "Bloqueada" : "Almacenaje"}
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
              <h3 className="mt-6">Contenido de la ubicación</h3>
              {contents.length ? (
                contents.map((i) => (
                  <div key={i.sku}>
                    <p>{i.name}</p>
                    <p className="font-mono muted mt-2">
                      {i.sku} · {i.disp} uds disponibles · {i.res} reservadas
                    </p>
                  </div>
                ))
              ) : (
                <p className="muted mt-2">
                  Sin artículos registrados en esta ubicación.
                </p>
              )}
              <p className="muted mt-4">
                Movimientos:{" "}
                {
                  movements.filter(
                    (m) =>
                      m.warehouse === warehouse &&
                      (m.origin === selected || m.destination === selected),
                  ).length
                }
              </p>
              <Button
                className="mt-6 w-full"
                onClick={() =>
                  runAction((d) => {
                    const key = `${warehouse}:${selected}`;
                    d.blockedLocations = blocked
                      ? d.blockedLocations.filter((l) => l !== key)
                      : [...new Set([...d.blockedLocations, key])];
                  }, setMessage)
                }
              >
                {blocked ? "Desbloquear ubicación" : "Bloquear ubicación"}
              </Button>
            </div>
          </Panel>
        </div>
      </div>
    </>
  );
}
