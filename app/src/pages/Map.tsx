import {
  useWarehouse,
  warehouseConsumer,
  runConsumerAction,
  normalizeSearch,
  defaultFloorConfig,
} from "../consumers/warehouse";
import { useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Badge,
  Button,
  Empty,
  Icon,
  PageHeader,
  Panel,
  SearchInput,
  useDebouncedValue,
} from "@estiba/ui";
import type { InventoryItem } from "../types";

export function WarehouseMap() {
  const {
    items,
    blockedLocations,
    movements,
    floorConfigByWarehouse,
    abcClassBySku,
  } = useWarehouse();
  const [params] = useSearchParams();
  const [selected, setSelected] = useState<string | null>(
    params.get("location") || null,
  );
  const [mode, setMode] = useState("occupancy");
  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 150);
  const [zoom, setZoom] = useState(1);
  const [message, setMessage] = useState("");

  const warehouse =
    params.get("warehouse") === "all"
      ? "MAD-01"
      : params.get("warehouse") || "MAD-01";

  const floorConfig = floorConfigByWarehouse[warehouse] || defaultFloorConfig;

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const stockByLocation = useMemo(() => {
    const map = new Map<string, (InventoryItem & { warehouse: string })[]>();
    for (const item of items) {
      if (item.warehouse !== warehouse) continue;
      const list = map.get(item.loc);
      if (list) list.push(item);
      else map.set(item.loc, [item]);
    }
    return map;
  }, [items, warehouse]);

  const blockedSet = useMemo(
    () => new Set(blockedLocations),
    [blockedLocations],
  );

  const contents = selected ? stockByLocation.get(selected) || [] : [];
  const blocked = selected
    ? blockedSet.has(`${warehouse}:${selected}`)
    : false;

  const selectedMovementsCount = useMemo(() => {
    if (!selected) return 0;
    let count = 0;
    for (const m of movements) {
      if (
        m.warehouse === warehouse &&
        (m.origin === selected || m.destination === selected)
      ) {
        count++;
      }
    }
    return count;
  }, [movements, warehouse, selected]);

  const toggleSelect = (code: string) => {
    setSelected((prev) => (prev === code ? null : code));
  };

  const colorForLocation = (loc: string, a: number, b: number) => {
    if (blockedSet.has(`${warehouse}:${loc}`)) return "var(--occ-blocked)";
    const at = stockByLocation.get(loc) || [];
    if (mode === "abc") {
      const topSku = at[0]?.sku;
      const cls = topSku ? abcClassBySku[topSku] : undefined;
      if (cls === "A") return "var(--success-soft)";
      if (cls === "B") return "var(--primary-soft)";
      if (cls === "C") return "var(--warning-soft)";
      return ["var(--success-soft)", "var(--primary-soft)", "var(--warning-soft)"][
        (a + b) % 3
      ];
    }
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
          <div
            className="floor-scroll"
            onClick={(e) => {
              if ((e.target as HTMLElement).closest("button")) return;
              setSelected(null);
            }}
          >
            <div className="floorplan" style={{ width: `${680 * zoom}px` }}>
              <div className="dock-row">
                {floorConfig.inboundDocks.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
              <div className="floor-reception">
                <span>
                  Recepción <strong>{floorConfig.zones.receptionPct} %</strong>
                </span>
                <span>
                  Control de calidad{" "}
                  <strong>{floorConfig.zones.qualityPct} %</strong>
                </span>
              </div>
              <div className="floor-storage">
                <div>
                  <h3>
                    Almacenaje{" "}
                    <small className="muted">
                      pasillos 01–{String(floorConfig.aislesCount).padStart(2, "0")},{" "}
                      {floorConfig.zones.storagePct} %
                    </small>
                  </h3>
                  <div className="aisles">
                    {Array.from({ length: floorConfig.aislesCount }, (_, a) => (
                      <div key={a}>
                        <span className="aisle-label">
                          {String(a + 1).padStart(2, "0")}
                        </span>
                        <div className="rack">
                          {Array.from(
                            { length: floorConfig.racksPerAisle },
                            (_, b) => {
                              const code = `${String(a + 1).padStart(2, "0")}-${String(b + 1).padStart(2, "0")}-C`;
                              return (
                                <button
                                  key={b}
                                  type="button"
                                  title={code}
                                  aria-label={`Ubicación ${code}`}
                                  aria-pressed={selected === code}
                                  className={`${selected === code ? "selected" : ""} ${debouncedQ && !normalizeSearch(code).includes(normalizeSearch(debouncedQ)) ? "opacity-25" : ""}`}
                                  style={{
                                    background: colorForLocation(code, a, b),
                                  }}
                                  onClick={() => toggleSelect(code)}
                                />
                              );
                            },
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
                <div className="cold-zone">
                  <h3>Frío</h3>
                  <p>{floorConfig.zones.coldPct} %</p>
                  <span>{floorConfig.coldChamberCode}</span>
                </div>
              </div>
              <div className="floor-picking">
                <h3>
                  Picking <small>{floorConfig.zones.pickingPct} %</small>
                </h3>
                {Array.from({ length: floorConfig.pickingRows }, (_, n) => (
                  <div key={n} className="picking-row">
                    <span>PK-0{n + 1}</span>
                    {Array.from({ length: floorConfig.pickingCols }, (_, b) => {
                      const code = `PK-0${n + 1}-${String(b + 1).padStart(2, "0")}`;
                      return (
                        <button
                          key={b}
                          type="button"
                          title={`PK-0${n + 1}-${b + 1}`}
                          aria-label={`Picking ${n + 1}, posición ${b + 1}`}
                          aria-pressed={selected === code}
                          className={selected === code ? "selected" : ""}
                          style={{ background: colorForLocation(code, n, b) }}
                          onClick={() => toggleSelect(code)}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
              <div className="floor-expedition">
                Expedición <strong>{floorConfig.zones.expeditionPct} %</strong>
              </div>
              <div className="dock-row">
                {floorConfig.outboundDocks.map((c) => (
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
                        : mode === "abc"
                          ? [
                              "var(--success-soft)",
                              "var(--primary-soft)",
                              "var(--warning-soft)",
                            ][i]
                          : ["var(--bg-muted)", "var(--warning-solid)"][i],
                  }}
                />
                {s}
              </span>
            ))}
          </div>
        </Panel>
        <div>
          {selected ? (
            <Panel
              title={selected}
              action={
                <button
                  type="button"
                  className="icon-button"
                  aria-label="Deseleccionar ubicación"
                  onClick={() => setSelected(null)}
                >
                  <Icon name="close" size={14} />
                </button>
              }
            >
              <div className="p-5">
                <Badge tone={blocked ? "danger" : "primary"}>
                  {blocked ? "Bloqueada" : "Almacenaje"}
                </Badge>
                <h3 className="mt-6 mb-3">Alzado de la estantería</h3>
                <div className="rack-elevation">
                  {floorConfig.elevationLevels.map((level, i) => (
                    <div key={level}>
                      <span>{level}</span>
                      {floorConfig.elevationModules.map((n) => {
                        const code = `03-${n}-${level}`;
                        return (
                          <button
                            key={n}
                            type="button"
                            aria-label={`Nivel ${level}, módulo ${n}`}
                            aria-pressed={selected === code}
                            style={{ background: colorForLocation(code, i, n) }}
                            onClick={() => toggleSelect(code)}
                          >
                            {n}
                          </button>
                        );
                      })}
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
                  Movimientos: {selectedMovementsCount}
                </p>
                <Button
                  className="mt-6 w-full"
                  onClick={() =>
                    runConsumerAction(
                      () =>
                        warehouseConsumer.toggleLocationLock(
                          warehouse,
                          selected,
                        ),
                      setMessage,
                    )
                  }
                >
                  {blocked ? "Desbloquear ubicación" : "Bloquear ubicación"}
                </Button>
              </div>
            </Panel>
          ) : (
            <Panel title="Ubicación">
              <Empty
                title="Ninguna ubicación seleccionada"
                detail="Haz clic en una estantería o posición de picking del plano para consultar su alzado y existencias."
              />
            </Panel>
          )}
        </div>
      </div>
    </>
  );
}
