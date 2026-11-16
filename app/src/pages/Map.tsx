import {
  useWarehouse,
  useWarehouseSelector,
  warehouseConsumer,
  runConsumerAction,
  normalizeSearch,
  selectMapFocus,
  selectFloorPlan,
  selectRackElevation,
} from "../consumers/warehouse";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  Badge,
  Button,
  Empty,
  Icon,
  PageHeader,
  Panel,
  SearchInput,
  Select,
  useDebouncedValue,
} from "@estiba/ui";
import type { InventoryItem } from "../types";

export function WarehouseMap() {
  const {
    warehouses,
    items,
    blockedLocations,
    movements,
    abcClassBySku,
    settings,
    receipts,
    shipments,
  } = useWarehouse();
  const [params, setParams] = useSearchParams();
  const selected = params.get("location");
  const setSelected = useCallback((location: string | null) => {
    const next = new URLSearchParams(params);
    if (location) next.set("location", location); else next.delete("location");
    setParams(next);
  }, [params, setParams]);
  const mapRef = useRef<HTMLDivElement>(null);
  const detailRef = useRef<HTMLDivElement>(null);
  const requestedMode = params.get("mode");
  const [localMode, setLocalMode] = useState("occupancy");
  const mode =
    requestedMode === "occupancy" ||
    requestedMode === "abc" ||
    requestedMode === "alerts"
      ? requestedMode
      : localMode;
  const setMode = (next: string) => {
    setLocalMode(next);
    if (params.has("mode")) {
      const nextParams = new URLSearchParams(params);
      nextParams.delete("mode");
      setParams(nextParams, { replace: true });
    }
  };
  const [q, setQ] = useState("");
  const debouncedQ = useDebouncedValue(q, 150);
  const [zoom, setZoom] = useState(selected ? 1.2 : 1);
  const [message, setMessage] = useState("");

  const warehouse = warehouses.find((warehouse) => warehouse.active !== false && warehouse.code === params.get("warehouse"))?.code ?? "";
  const floorPlan = useWarehouseSelector((state) => selectFloorPlan(state, warehouse));
  const floorConfig = floorPlan;
  const elevation = useWarehouseSelector((state) => selectRackElevation(state, warehouse, selected));

  const selectedCell = useWarehouseSelector((state) => selectMapFocus(state, warehouse, selected));

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setSelected(null);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [setSelected]);

  useEffect(() => {
    if (!selected) return;
    const frame = requestAnimationFrame(() => {
      const cell = Array.from(mapRef.current?.querySelectorAll<HTMLButtonElement>("[data-location]") ?? [])
        .find((element) => element.dataset.location === selectedCell);
      cell?.scrollIntoView({ block: "center", inline: "center", behavior: "instant" });
      if (window.matchMedia("(max-width: 900px)").matches) detailRef.current?.scrollIntoView({ block: "start", behavior: "instant" });
    });
    return () => cancelAnimationFrame(frame);
  }, [selected, selectedCell, warehouse]);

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
    setSelected(selected === code ? null : code);
  };

  const rackContents = useMemo(() => {
    const racks = new Map<string, (InventoryItem & { warehouse: string })[]>();
    for (const [location, contents] of stockByLocation) {
      const rack = location.slice(0, location.lastIndexOf("-"));
      racks.set(rack, [...(racks.get(rack) ?? []), ...contents]);
    }
    return racks;
  }, [stockByLocation]);
  const storageLocations = floorConfig?.aisles.flatMap((aisle) => aisle.locations) ?? [];
  const pickingLocations = floorConfig?.picking.flatMap((row) => row.locations) ?? [];
  const hasStock = (contents: InventoryItem[] = []) => contents.some((item) => item.disp + item.res > 0);
  const occupiedRacks = storageLocations.filter((location) => hasStock(rackContents.get(location.slice(0, location.lastIndexOf("-"))))).length;
  const occupiedPicking = pickingLocations.filter((location) => hasStock(stockByLocation.get(location))).length;
  const warehouseReceipts = receipts.filter((receipt) => receipt.warehouse === warehouse);
  const colorForLocation = (loc: string, rack = false) => {
    const prefix = loc.slice(0, loc.lastIndexOf("-"));
    const locked = blockedSet.has(`${warehouse}:${loc}`) || (rack && [...blockedSet].some((key) => key.startsWith(`${warehouse}:${prefix}-`)));
    if (locked) return "var(--occ-blocked)";
    const at = (rack ? rackContents.get(prefix) : stockByLocation.get(loc)) || [];
    if (mode === "abc") {
      const topSku = at[0]?.sku;
      const cls = topSku ? abcClassBySku[topSku] : undefined;
      if (cls === "A") return "var(--success-soft)";
      if (cls === "B") return "var(--primary-soft)";
      if (cls === "C") return "var(--warning-soft)";
      return "var(--occ-empty)";
    }
    if (!at.length) return "var(--occ-empty)";
    if (mode === "alerts")
      return at.some((i) => i.disp < i.min)
        ? "var(--warning-solid)"
        : "var(--bg-muted)";
    return hasStock(at) ? "var(--occ-mid)" : "var(--occ-empty)";
  };

  if (!warehouse || !floorConfig) return <>
    <PageHeader title="Mapa del almacén" />
    <Panel title="Selecciona un almacén"><Empty title={warehouse ? "Sin plano disponible" : "Elige un almacén para ver su mapa"}
      detail="Selecciona un almacén en la barra superior para consultar su distribución y ubicaciones." /></Panel>
  </>;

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
              placeholder="Buscar ubicación"
            />
            <Select label="Colorear por" value={mode} onChange={setMode}
              options={[{ value: "occupancy", label: "Ocupación" }, { value: "abc", label: "Rotación ABC" }, { value: "alerts", label: "Alertas" }]} />
          </div>
          <div
            ref={mapRef}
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
                  Recepción <strong>{warehouseReceipts.filter((receipt) => receipt.status !== "Confirmada").length} pendientes</strong>
                </span>
                <span>
                  Control de calidad{" "}
                  <strong>{warehouseReceipts.filter((receipt) => receipt.status === "Control de calidad").length} pendientes</strong>
                </span>
              </div>
              <div className="floor-storage">
                <div>
                  <h3>
                    Almacenaje{" "}
                    <small className="muted">
                      pasillos {floorConfig.aisles[0]?.code}–{floorConfig.aisles.at(-1)?.code},{" "}
                      {occupiedRacks}/{storageLocations.length} módulos con stock
                    </small>
                  </h3>
                  <div className="aisles">
                    {floorConfig.aisles.map((aisle) => (
                      <div key={aisle.code}>
                        <span className="aisle-label">
                          {aisle.code}
                        </span>
                        <div className="rack">
                          {aisle.locations.map((code) => {
                            return (
                              <button
                                key={code}
                                type="button"
                                title={code}
                                data-location={code}
                                aria-label={`Ubicación ${code}`}
                                aria-pressed={selectedCell === code}
                                className={`${selectedCell === code ? "selected" : ""} ${debouncedQ && !normalizeSearch(code).includes(normalizeSearch(debouncedQ)) ? "opacity-25" : ""}`}
                                style={{
                                  background: colorForLocation(code, true),
                                }}
                                onClick={() => toggleSelect(code)}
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
                  <p>{(stockByLocation.get(floorConfig.coldChamberCode) ?? []).reduce((total, item) => total + item.disp + item.res, 0)} uds</p>
                  <span>{floorConfig.coldChamberCode}</span>
                </div>
              </div>
              <div className="floor-picking">
                <h3>
                  Picking <small>{occupiedPicking}/{pickingLocations.length} ubicaciones con stock</small>
                </h3>
                {floorConfig.picking.map((row) => (
                  <div key={row.code} className="picking-row">
                    <span>{row.code}</span>
                    {row.locations.map((code) => {
                      return (
                        <button
                          key={code}
                          type="button"
                          title={code}
                                  data-location={code}
                          aria-label={`Picking ${code}`}
                          aria-pressed={selectedCell === code}
                          className={selectedCell === code ? "selected" : ""}
                          style={{ background: colorForLocation(code) }}
                          onClick={() => toggleSelect(code)}
                        />
                      );
                    })}
                  </div>
                ))}
              </div>
              <div className="floor-expedition">
                Expedición <strong>{shipments.filter((shipment) => shipment.warehouse === warehouse && shipment.status !== "Expedido").length} pendientes</strong>
              </div>
              <div className="dock-row">
                {floorConfig.outboundDocks.map((c) => (
                  <span key={c}>{c}</span>
                ))}
              </div>
            </div>
          </div>
          <div className="map-legend">
            {(settings.mapLegendRanges[mode as keyof typeof settings.mapLegendRanges] ?? []).map((s, i) => (
              <span key={s}>
                <i
                  style={{
                    background:
                      mode === "occupancy"
                        ? [
                            "var(--occ-empty)",
                            "var(--occ-mid)",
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
        <div className="map-detail" ref={detailRef}>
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
                  {elevation.map(({ level, modules }) => (
                    <div key={level} style={{ gridTemplateColumns: `20px repeat(${modules.length}, 1fr)` }}>
                      <span>{level}</span>
                      {modules.map(({ module: n, code }) => {
                        return (
                          <button
                            key={n}
                            type="button"
                            aria-label={`Nivel ${level}, módulo ${n}`}
                            aria-pressed={selected === code}
                            style={{ background: colorForLocation(code) }}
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
