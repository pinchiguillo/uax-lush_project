import { useMemo, useState } from "react";
import {
  Button,
  Badge,
  Icon,
  Modal,
  PageHeader,
  Panel,
  WarehouseBadge,
} from "@estiba/ui";
import {
  useWarehouse,
  warehouseConsumer,
  runConsumerAction,
  transferTotals,
  defaultFloorConfig,
} from "../consumers/warehouse";
import type { TransferLine } from "../types";

export function Transfer() {
  const {
    transfersList,
    items,
    warehouses,
    carriers,
    vehicleTypes,
    floorConfigByWarehouse,
    transferSeed,
  } = useWarehouse();

  const activeWarehouses = useMemo(
    () => warehouses.filter((w) => w.active !== false),
    [warehouses],
  );

  const [lines, setLines] = useState<TransferLine[]>(() =>
      transferSeed.map((l) => ({ ...l })),
    ),
    [removedLine, setRemovedLine] = useState<{
      line: TransferLine;
      index: number;
    } | null>(null),
    [editingLineSku, setEditingLineSku] = useState<string | null>(null),
    [editQty, setEditQty] = useState<number>(0),
    [editDest, setEditDest] = useState<string>(""),
    [message, setMessage] = useState(""),
    [step, setStep] = useState(0),
    [originWh, setOriginWh] = useState("BCN-02"),
    [destWh, setDestWh] = useState("MAD-01"),
    [carrier, setCarrier] = useState(carriers[0] || "Rhenus Logistics"),
    [vehicleType, setVehicleType] = useState(
      vehicleTypes[0] || "Lona tautliner (hasta 33 palés)",
    ),
    [pickupDate, setPickupDate] = useState(() =>
      new Date().toISOString().slice(0, 10),
    ),
    [dock, setDock] = useState("M-E1");

  const destDocks =
    (floorConfigByWarehouse[destWh] || defaultFloorConfig).inboundDocks;

  const itemsByWhAndSku = useMemo(() => {
    const map = new Map<string, (typeof items)[number]>();
    for (const item of items) {
      map.set(`${item.warehouse}:${item.sku}`, item);
    }
    return map;
  }, [items]);

  const currentLines = useMemo(
    () =>
      lines.map((l) => {
        const originItem = itemsByWhAndSku.get(`${originWh}:${l.sku}`);
        const destItem = itemsByWhAndSku.get(`${destWh}:${l.sku}`);
        const destStock = destItem ? destItem.disp : 0;
        const destMin = destItem ? destItem.min : l.madMin;
        return {
          ...l,
          avail: originItem?.disp || 0,
          min: originItem?.min ?? l.min,
          dest: destItem?.loc || l.dest,
          destStock,
          destMin,
        };
      }),
    [lines, itemsByWhAndSku, originWh, destWh],
  );

  const [submitting, setSubmitting] = useState(false);
  const [advancingCode, setAdvancingCode] = useState<string | null>(null);
  const totals = transferTotals(currentLines);

  const quantity = (sku: string, qty: number) => {
    const validQty = Number.isFinite(qty)
      ? Math.max(0, Math.min(99999, Math.trunc(qty)))
      : 0;
    setLines(lines.map((l) => (l.sku === sku ? { ...l, qty: validQty } : l)));
  };

  const handleRemoveLine = (sku: string) => {
    const index = lines.findIndex((x) => x.sku === sku);
    if (index === -1) return;
    const target = lines[index];
    setRemovedLine({ line: target, index });
    setLines(lines.filter((x) => x.sku !== sku));
  };

  const handleUndoRemove = () => {
    if (!removedLine) return;
    const next = [...lines];
    next.splice(removedLine.index, 0, removedLine.line);
    setLines(next);
    setRemovedLine(null);
  };

  const openEditModal = (line: (typeof currentLines)[number]) => {
    setEditingLineSku(line.sku);
    setEditQty(line.qty);
    setEditDest(line.dest);
  };

  const save = () => {
    try {
      localStorage.setItem("estiba-transfer-draft", JSON.stringify(lines));
      setMessage(
        "Borrador guardado en este navegador. No se ha enviado al servidor.",
      );
    } catch {
      setMessage("No se pudo guardar el borrador en este navegador.");
    }
  };
  const restore = () => {
    try {
      const saved = JSON.parse(
        localStorage.getItem("estiba-transfer-draft") || "null",
      );
      if (!Array.isArray(saved)) throw Error();
      const restored = saved.map((l) => {
        const base = transferSeed.find((x) => x.sku === l.sku);
        if (!base || !Number.isInteger(l.qty) || l.qty < 0) throw Error();
        return { ...base, qty: l.qty };
      });
      setLines(restored);
      setMessage("Borrador local recuperado.");
    } catch {
      setMessage("No hay un borrador válido guardado.");
    }
  };

  const editingLine = currentLines.find((l) => l.sku === editingLineSku);

  return (
    <>
      <PageHeader title="Nuevo traspaso" subtitle="Traspasos / Nuevo traspaso">
        <Button onClick={restore}>Recuperar borrador</Button>
      </PageHeader>
      <div className="transfer-steps">
        {["Origen y destino", "Artículos", "Transporte", "Revisión"].map(
          (s, i) => (
            <button
              key={s}
              type="button"
              onClick={() => setStep(i)}
              className={step === i ? "active" : ""}
            >
              <span>{i < step ? <Icon name="check" size={14} /> : i + 1}</span>
              {s}
            </button>
          ),
        )}
      </div>
      {message && (
        <p role="status" className="alert mb-5">
          {message}
        </p>
      )}
      {removedLine && (
        <div
          role="status"
          className="alert mb-5 flex justify-between items-center gap-3"
        >
          <span>
            Se ha quitado <strong>{removedLine.line.name}</strong> (
            {removedLine.line.sku}) del traspaso.
          </span>
          <div className="flex gap-2">
            <Button onClick={handleUndoRemove}>Deshacer</Button>
            <Button onClick={() => setRemovedLine(null)}>Cerrar</Button>
          </div>
        </div>
      )}

      {step === 0 && (
        <div className="detail-layout">
          <Panel title="Selección de almacén de origen y destino">
            <div className="p-6 space-y-5">
              <div className="grid md:grid-cols-2 gap-4">
                <label className="form-field">
                  Almacén de origen (salida)
                  <select
                    value={originWh}
                    onChange={(e) => setOriginWh(e.target.value)}
                  >
                    {activeWarehouses.map((w) => (
                      <option key={w.code} value={w.code}>
                        {w.code} · {w.name} ({w.city})
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  Almacén de destino (entrada)
                  <select
                    value={destWh}
                    onChange={(e) => {
                      const nextWh = e.target.value;
                      setDestWh(nextWh);
                      const nextDocks = (
                        floorConfigByWarehouse[nextWh] || defaultFloorConfig
                      ).inboundDocks;
                      if (!nextDocks.includes(dock)) {
                        setDock(nextDocks[0] || "M-E1");
                      }
                    }}
                  >
                    {activeWarehouses.map((w) => (
                      <option key={w.code} value={w.code}>
                        {w.code} · {w.name} ({w.city})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid md:grid-cols-2 gap-4">
                <label className="form-field">
                  Ventana de recogida prevista
                  <input
                    value={pickupDate}
                    onChange={(e) => setPickupDate(e.target.value)}
                  />
                </label>
                <label className="form-field">
                  Muelle reservado en destino
                  <select
                    value={dock}
                    onChange={(e) => setDock(e.target.value)}
                  >
                    {destDocks.map((d) => (
                      <option key={d} value={d}>
                        Muelle {d}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="flex justify-end gap-2">
                <Button variant="primary" onClick={() => setStep(1)}>
                  Continuar a artículos
                </Button>
              </div>
            </div>
          </Panel>
          <Panel title="Traspasos en curso">
            <div className="p-5 space-y-4">
              {transfersList.map((tr) => (
                <div
                  key={tr.code}
                  className="pb-3 border-b border-line text-sm"
                >
                  <div className="flex justify-between items-center">
                    <strong className="font-mono">{tr.code}</strong>
                    <Badge
                      tone={
                        tr.status === "Sin recoger"
                          ? "warning"
                          : tr.status === "Recibido"
                            ? "success"
                            : "primary"
                      }
                    >
                      {tr.status}
                    </Badge>
                  </div>
                  <p className="mt-2">
                    <WarehouseBadge code={tr.origin} /> →{" "}
                    <WarehouseBadge code={tr.destination} />
                  </p>
                  <small className="muted block mt-1">
                    {tr.pallets} palés ({tr.units} uds) · {tr.scheduledDate}
                  </small>
                </div>
              ))}
            </div>
          </Panel>
        </div>
      )}

      {step === 2 && (
        <div className="detail-layout">
          <Panel title="Transporte y condiciones de carga">
            <div className="p-6 space-y-5">
              <div className="grid md:grid-cols-2 gap-4">
                <label className="form-field">
                  Agencia o transportista
                  <select
                    value={carrier}
                    onChange={(e) => setCarrier(e.target.value)}
                  >
                    {carriers.map((c) => (
                      <option key={c} value={c}>
                        {c}
                      </option>
                    ))}
                  </select>
                </label>
                <label className="form-field">
                  Tipo de vehículo
                  <select
                    value={vehicleType}
                    onChange={(e) => setVehicleType(e.target.value)}
                  >
                    {vehicleTypes.map((v) => (
                      <option key={v} value={v}>
                        {v}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <label className="form-field">
                Instrucciones para muelle y conductor
                <textarea
                  defaultValue={`Cargar en muelle de salida de ${originWh}. Descarga concertada en ${destWh} (${dock}).`}
                />
              </label>
              <div className="flex justify-between">
                <Button onClick={() => setStep(1)}>Volver a artículos</Button>
                <Button variant="primary" onClick={() => setStep(3)}>
                  Continuar a revisión
                </Button>
              </div>
            </div>
          </Panel>
          <Panel title="Carga consolidada">
            <div className="p-5 space-y-3">
              <div className="flex justify-between py-2 border-b border-line">
                <span className="muted">Palés estimados</span>
                <strong>{totals.pallets} EU-palés</strong>
              </div>
              <div className="flex justify-between py-2 border-b border-line">
                <span className="muted">Peso bruto</span>
                <strong>{totals.kg} kg</strong>
              </div>
              <div className="flex justify-between py-2">
                <span className="muted">Ocupación de camión</span>
                <strong>{Math.round((totals.pallets / 33) * 100)} %</strong>
              </div>
            </div>
          </Panel>
        </div>
      )}

      {step === 3 && (
        <div className="detail-layout">
          <Panel title="Revisión antes de emitir">
            <div className="p-6 space-y-5">
              <div className="flex flex-wrap gap-6 items-center pb-4 border-b border-line">
                <div>
                  <small className="muted">Origen</small>
                  <p className="mt-1">
                    <WarehouseBadge code={originWh} /> {pickupDate}
                  </p>
                </div>
                <Icon name="arrow" />
                <div>
                  <small className="muted">Destino</small>
                  <p className="mt-1">
                    <WarehouseBadge code={destWh} /> Muelle {dock}
                  </p>
                </div>
                <div>
                  <small className="muted">Transportista</small>
                  <p className="mt-1 font-semibold">{carrier}</p>
                </div>
              </div>
              <div className="table-scroll">
                <table>
                  <thead>
                    <tr>
                      <th>SKU</th>
                      <th>Artículo</th>
                      <th>Cantidad</th>
                      <th>Ubicación destino ({destWh})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {currentLines.map((l) => (
                      <tr key={l.sku}>
                        <td className="font-mono">{l.sku}</td>
                        <td>{l.name}</td>
                        <td>
                          <strong>{l.qty} uds</strong>
                        </td>
                        <td className="font-mono">{l.dest}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <div className="flex justify-between">
                <Button onClick={() => setStep(1)}>Volver a artículos</Button>
                <Button
                  variant="primary"
                  disabled={totals.invalid || submitting}
                  onClick={() => {
                    if (submitting) return;
                    setSubmitting(true);
                    void runConsumerAction(
                      () =>
                        warehouseConsumer.createTransferOrder({
                          originWh,
                          destWh,
                          pickupDate,
                          carrier,
                          lines: currentLines.map((l) => ({
                            sku: l.sku,
                            qty: l.qty,
                            dest: l.dest,
                            pallet: l.pallet,
                            kg: l.kg,
                          })),
                        }),
                      setMessage,
                    )
                      .then((saved) => {
                        if (saved) setLines([]);
                      })
                      .finally(() => setSubmitting(false));
                  }}
                >
                  Confirmar y crear traspaso
                </Button>
              </div>
            </div>
          </Panel>
          <Panel title="Resumen final">
            <div className="p-5 space-y-3">
              <div className="flex justify-between py-2 border-b border-line">
                <span className="muted">Líneas</span>
                <strong>{lines.length}</strong>
              </div>
              <div className="flex justify-between py-2 border-b border-line">
                <span className="muted">Unidades totales</span>
                <strong>{totals.units}</strong>
              </div>
              <div className="flex justify-between py-2">
                <span className="muted">Palés / Peso</span>
                <strong>
                  {totals.pallets} palés · {totals.kg} kg
                </strong>
              </div>
            </div>
          </Panel>
        </div>
      )}

      {step === 1 && (
        <div className="detail-layout">
          <div>
            <Panel title="Origen y destino">
              <div className="flex flex-wrap gap-8 p-5">
                <div>
                  <small className="muted">Sale de</small>
                  <p className="my-2">
                    <WarehouseBadge code={originWh} />
                  </p>
                  <small>{pickupDate}</small>
                </div>
                <Icon name="arrow" />
                <div>
                  <small className="muted">Llega a</small>
                  <p className="my-2">
                    <WarehouseBadge code={destWh} />
                  </p>
                  <small>Muelle {dock}</small>
                </div>
              </div>
            </Panel>
            <div className="mt-5">
              <Panel title="Artículos" action={<Badge>{lines.length}</Badge>}>
                <p className="p-5 muted text-sm">
                  Artículos seleccionados para trasladar de {originWh} a{" "}
                  {destWh}
                </p>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Artículo</th>
                        <th>Cantidad a traspasar</th>
                        <th>Destino en {destWh}</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {currentLines.map((l) => (
                        <tr key={l.sku}>
                          <td>
                            <strong>{l.name}</strong>
                            <small className="font-mono">{l.sku}</small>
                            <small>
                              {l.avail} uds en {originWh} · mín. {l.min}
                            </small>
                          </td>
                          <td>
                            <div className="quantity-control">
                              <button
                                type="button"
                                aria-label={`Restar 10 a ${l.sku}`}
                                onClick={() => quantity(l.sku, l.qty - 10)}
                              >
                                <Icon name="minus" size={14} />
                              </button>
                              <input
                                aria-label={`Cantidad de ${l.sku}`}
                                aria-invalid={l.qty > l.avail || l.qty <= 0}
                                type="number"
                                min="1"
                                max="99999"
                                value={l.qty}
                                onChange={(e) =>
                                  quantity(l.sku, Number(e.target.value))
                                }
                              />
                              <button
                                type="button"
                                aria-label={`Sumar 10 a ${l.sku}`}
                                onClick={() => quantity(l.sku, l.qty + 10)}
                              >
                                <Icon name="plus" size={14} />
                              </button>
                            </div>
                            {l.qty > l.avail ? (
                              <small className="danger!">
                                Solo hay {l.avail} uds disponibles.
                              </small>
                            ) : l.qty <= 0 ? (
                              <small className="danger!">
                                Introduce una cantidad mayor que cero.
                              </small>
                            ) : l.avail - l.qty < l.min ? (
                              <small className="warning!">
                                {originWh} quedaría bajo mínimo.
                              </small>
                            ) : (
                              <small>
                                {Math.ceil(l.qty / l.pallet)} palés estimados
                              </small>
                            )}
                          </td>
                          <td>
                            <code>{l.dest}</code>
                            <small>
                              {l.destStock} → {l.destStock + l.qty} uds (mín.{" "}
                              {l.destMin})
                            </small>
                          </td>
                          <td>
                            <div className="flex items-center gap-1 justify-end">
                              <Button
                                aria-label={`Editar ${l.sku}`}
                                onClick={() => openEditModal(l)}
                              >
                                Editar
                              </Button>
                              <button
                                type="button"
                                className="icon-button"
                                aria-label={`Quitar ${l.sku}`}
                                onClick={() => handleRemoveLine(l.sku)}
                              >
                                <Icon name="close" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </Panel>
            </div>
          </div>
          <Panel title="Resumen">
            <div className="p-5">
              <div className="flex gap-3 mb-6">
                <WarehouseBadge code={originWh} />
                <Icon name="arrow" />
                <WarehouseBadge code={destWh} />
              </div>
              {[
                ["Unidades", totals.units],
                ["Palés estimados", totals.pallets],
                ["Peso estimado", `${totals.kg} kg`],
                ["Líneas", lines.length],
              ].map(([s, n]) => (
                <div
                  key={s}
                  className="flex justify-between py-3 border-b border-line"
                >
                  <span className="muted">{s}</span>
                  <strong>{n}</strong>
                </div>
              ))}
              <h3 className="mt-6 mb-3">Efecto del traspaso</h3>
              <p className="muted text-sm">
                En {destWh} cubre el mínimo de{" "}
                {
                  currentLines.filter(
                    (l) => l.destStock + l.qty >= l.destMin,
                  ).length
                }{" "}
                artículos.
              </p>
              {totals.invalid && (
                <p className="alert mt-5">
                  Corrige las cantidades para continuar. Debe haber al menos una
                  línea válida.
                </p>
              )}
              <Button
                variant="primary"
                className="w-full mt-6"
                disabled={totals.invalid}
                onClick={() => setStep(2)}
              >
                Continuar a transporte
              </Button>
              <Button className="w-full mt-2" onClick={save}>
                Guardar borrador
              </Button>
            </div>
          </Panel>
        </div>
      )}
      <Panel title="Traspasos registrados">
        <div className="table-scroll">
          <table>
            <thead>
              <tr>
                <th>Código</th>
                <th>Origen</th>
                <th>Destino</th>
                <th>Unidades</th>
                <th>Estado</th>
                <th>Acción</th>
              </tr>
            </thead>
            <tbody>
              {transfersList.map((t) => (
                <tr key={t.code}>
                  <td>{t.code}</td>
                  <td>{t.origin}</td>
                  <td>{t.destination}</td>
                  <td>{t.units}</td>
                  <td>{t.status}</td>
                  <td>
                    {t.lines?.length &&
                    ["Sin recoger", "En preparación", "En tránsito"].includes(
                      t.status,
                    ) ? (
                      <Button
                        disabled={advancingCode === t.code}
                        onClick={async () => {
                          if (advancingCode) return;
                          setAdvancingCode(t.code);
                          try {
                            await runConsumerAction(
                              () =>
                                warehouseConsumer.advanceTransferOrder(t.code),
                              setMessage,
                            );
                          } finally {
                            setAdvancingCode(null);
                          }
                        }}
                      >
                        {t.status === "En preparación" ||
                        t.status === "Sin recoger"
                          ? "Confirmar recogida"
                          : "Confirmar recepción"}
                      </Button>
                    ) : (
                      "—"
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Panel>

      {editingLine && (
        <Modal
          title={`Editar línea · ${editingLine.sku}`}
          onClose={() => setEditingLineSku(null)}
        >
          <form
            onSubmit={(e) => {
              e.preventDefault();
              setLines(
                lines.map((l) =>
                  l.sku === editingLine.sku
                    ? {
                        ...l,
                        qty: Math.max(0, Math.min(99999, Math.trunc(editQty))),
                        dest: editDest.trim() || l.dest,
                      }
                    : l,
                ),
              );
              setEditingLineSku(null);
            }}
          >
            <p className="muted text-sm mb-4">
              {editingLine.name} · Disponible en {originWh}:{" "}
              <strong>{editingLine.avail} uds</strong>
            </p>
            <label className="form-field">
              Cantidad a traspasar (uds)
              <input
                type="number"
                min={1}
                max={editingLine.avail}
                step={1}
                required
                value={editQty}
                onChange={(e) => setEditQty(Number(e.target.value))}
              />
            </label>
            <label className="form-field">
              Ubicación de destino en {destWh}
              <input
                required
                value={editDest}
                onChange={(e) => setEditDest(e.target.value)}
              />
            </label>
            <div className="flex justify-end gap-2 mt-4">
              <Button type="button" onClick={() => setEditingLineSku(null)}>
                Cancelar
              </Button>
              <Button variant="primary" type="submit">
                Aplicar cambios
              </Button>
            </div>
          </form>
        </Modal>
      )}
    </>
  );
}
