import { OperationConfirmation } from "../components/OperationConfirmation";
import { useSearchParams } from "react-router-dom";
import { useMemo, useState } from "react";
import {
  Button,
  Badge,
  Icon,
  Modal,
  PageHeader,
  Panel,
  WarehouseBadge,
} from "../ui";
import {
  useWarehouse,
  warehouseConsumer,
  runConsumerAction,
  transferTotals,
  resolveWarehouse,
  selectTransferLines,
} from "../consumers/warehouse";
import type { TransferLine, TransferRecord } from "../types";

// Fecha local (no UTC) en formato AAAA-MM-DD, que es lo que usa input type="date".
const today = () => new Date().toLocaleDateString("sv-SE");

export function Transfer() {
  const state = useWarehouse();
  const [params] = useSearchParams();
  const {
    operationalPolicy, vehicleCatalog,
    transfersList,
    warehouses,
    carriers,
    vehicleTypes,
    floorConfigByWarehouse,
    transferSeed,
  } = state;

  const activeWarehouses = useMemo(
    () => warehouses.filter((w) => w.active !== false),
    [warehouses],
  );

  const initialOrigin = resolveWarehouse(warehouses, params.get("warehouse"));
  const initialDestination = activeWarehouses.find((warehouse) => warehouse.code !== initialOrigin)?.code ?? "";
  const [lines, setLines] = useState<TransferLine[]>([]),
    [removedLine, setRemovedLine] = useState<{
      line: TransferLine;
      index: number;
    } | null>(null),
    [editingLineSku, setEditingLineSku] = useState<string | null>(null),
    [editQty, setEditQty] = useState<number>(0),
    [editDest, setEditDest] = useState<string>(""),
    [message, setMessage] = useState(""),
    [step, setStep] = useState(0),
    [requestedOrigin, setOriginWh] = useState(initialOrigin),
    [requestedDestination, setDestWh] = useState(initialDestination),
    [requestedCarrier, setCarrier] = useState(carriers[0] || ""),
    [requestedVehicleType, setVehicleType] = useState(
      vehicleTypes[0] || "",
    ),
    [pickupDate, setPickupDate] = useState(today),
    [instructions, setInstructions] = useState<string | null>(null),
    [dock, setDock] = useState(floorConfigByWarehouse[initialDestination]?.inboundDocks[0] ?? "");

  const originWh = resolveWarehouse(warehouses, requestedOrigin);
  const destWh = activeWarehouses.find((warehouse) => warehouse.code === requestedDestination && warehouse.code !== originWh)?.code
    ?? activeWarehouses.find((warehouse) => warehouse.code !== originWh)?.code ?? "";
  const carrier = carriers.includes(requestedCarrier) ? requestedCarrier : carriers[0] ?? "";
  const vehicleType = vehicleTypes.includes(requestedVehicleType) ? requestedVehicleType : vehicleTypes[0] ?? "";
  const destDocks = floorConfigByWarehouse[destWh]?.inboundDocks ?? [];
  const selectedDock = destDocks.includes(dock) ? dock : destDocks[0] ?? "";
  const palletCapacity = vehicleCatalog.find((vehicle) => vehicle.name === vehicleType)?.palletCapacity;
  const [destinationOverrides, setDestinationOverrides] = useState<Record<string, string>>({});
  const currentLines = selectTransferLines(state, lines, originWh, destWh).map((line) => ({
    ...line, dest: destinationOverrides[`${destWh}:${line.sku}`] || line.dest,
  }));

  const pickupValid = pickupDate >= today();
  const defaultInstructions = `Cargar en muelle de salida de ${originWh}. Descarga concertada en ${destWh} (${selectedDock}).`;
  const canContinue = !!originWh && !!destWh && !!selectedDock && pickupValid;
  // Sin stock del SKU en el destino no hay ubicación sugerida: hay que elegirla con «Editar».
  const missingDest = currentLines.filter((line) => !line.dest.trim()).map((line) => line.sku);
  // transferSeed hace de catálogo (palé y peso por SKU): solo se pueden añadir artículos con esos datos.
  const addableLines = transferSeed.filter((seed) =>
    !lines.some((l) => l.sku === seed.sku) &&
    state.items.some((i) => i.warehouse === originWh && i.sku === seed.sku && i.disp > 0));
  const [submitting, setSubmitting] = useState(false);
  // Por id: el código solo es único en el almacén de origen.
  const [pendingTransfer, setPendingTransfer] = useState<{ id: string; status: TransferRecord["status"] } | null>(null);
  const confirmingTransfer = transfersList.find((transfer) => transfer.id === pendingTransfer?.id);
  const totals = transferTotals(currentLines);
  const overCapacity = !!palletCapacity && totals.pallets > palletCapacity;

  const quantity = (sku: string, qty: number) => {
    const validQty = Number.isFinite(qty)
      ? Math.max(0, Math.min(operationalPolicy.maxTransferQuantity, Math.trunc(qty)))
      : 0;
    setLines(lines.map((l) => (l.sku === sku ? { ...l, qty: validQty } : l)));
  };

  const handleAddLine = (sku: string) => {
    const seed = transferSeed.find((l) => l.sku === sku);
    if (seed) setLines([...lines, { ...seed, qty: 1 }]);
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
      warehouseConsumer.saveTransferDraft({ originWh, destWh, carrier, vehicleType, pickupDate, lines });
      setMessage(
        "Borrador guardado en este navegador. No se ha enviado al servidor.",
      );
    } catch {
      setMessage("No se pudo guardar el borrador en este navegador.");
    }
  };
  const restore = () => {
    try {
      const draft = warehouseConsumer.restoreTransferDraft();
      setOriginWh(draft.originWh);
      setDestWh(draft.destWh);
      setCarrier(draft.carrier);
      setVehicleType(draft.vehicleType);
      setPickupDate(draft.pickupDate);
      setLines(draft.lines);
      setRemovedLine(null);
      setDestinationOverrides({});
      setMessage("Borrador local recuperado.");
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "No hay un borrador válido guardado.");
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
              disabled={i > step}
              aria-current={step === i ? "step" : undefined}
              onClick={() => {
                if (i < step) setStep(i);
              }}
              className={step === i ? "active" : i < step ? "completed" : ""}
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
        <div className="detail-layout mb-6">
          <Panel title="Selección de almacén de origen y destino">
            <div className="p-6 space-y-5">
              <div className="grid md:grid-cols-2 gap-6">
                <label className="form-field">
                  Almacén de origen (salida)
                  <select
                    value={originWh}
                    onChange={(e) => {
                      setOriginWh(e.target.value);
                      // El stock es por almacén: las líneas del origen anterior ya no valen.
                      setLines([]);
                    }}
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
                      const nextDocks = floorConfigByWarehouse[nextWh]?.inboundDocks ?? [];
                      if (!nextDocks.includes(dock)) {
                        setDock(nextDocks[0] || "");
                      }
                    }}
                  >
                    {activeWarehouses.map((w) => (
                      <option key={w.code} value={w.code} disabled={w.code === originWh}>
                        {w.code} · {w.name} ({w.city})
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <div className="grid md:grid-cols-2 gap-6">
                <label className="form-field">
                  Fecha de recogida prevista
                  <input
                    type="date"
                    required
                    min={today()}
                    value={pickupDate}
                    onChange={(e) => setPickupDate(e.target.value)}
                  />
                </label>
                <label className="form-field">
                  Muelle reservado en destino
                  <select
                    value={selectedDock}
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
                {!destWh && <p role="alert" className="muted text-sm">No hay otro almacén activo como destino.</p>}
                {destWh && !selectedDock && <p role="alert" className="muted text-sm">El destino no tiene muelles de entrada.</p>}
                {!pickupValid && <p role="alert" className="muted text-sm">Indica una fecha de recogida que no sea pasada.</p>}
                <Button variant="primary" disabled={!canContinue} onClick={() => setStep(1)}>
                  Continuar a artículos
                </Button>
              </div>
            </div>
          </Panel>
          <Panel title="Traspasos en curso">
            <div className="p-5 space-y-4">
              {transfersList.filter((tr) => tr.status !== "Recibido").map((tr) => (
                <div
                  key={tr.id}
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
                    <WarehouseBadge code={tr.origin} colorIndex={warehouses.find((warehouse) => warehouse.code === tr.origin)?.n} /> →{" "}
                    <WarehouseBadge code={tr.destination} colorIndex={warehouses.find((warehouse) => warehouse.code === tr.destination)?.n} />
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
        <div className="detail-layout mb-6">
          <Panel title="Transporte y condiciones de carga">
            <div className="p-6 space-y-5">
              <div className="grid md:grid-cols-2 gap-6">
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
                  value={instructions ?? defaultInstructions}
                  onChange={(e) => setInstructions(e.target.value)}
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
                <strong>{palletCapacity ? `${Math.round((totals.pallets / palletCapacity) * 100)} %` : "Sin capacidad registrada"}</strong>
              </div>
              {overCapacity && <p className="alert" role="alert">Excede la capacidad del vehículo ({totals.pallets} de {palletCapacity} palés).</p>}
            </div>
          </Panel>
        </div>
      )}

      {step === 3 && (
        <div className="detail-layout mb-6">
          <Panel title="Revisión antes de emitir">
            <div className="p-6 space-y-5">
              <div className="flex flex-wrap gap-6 items-center pb-4 border-b border-line">
                <div>
                  <small className="muted">Origen</small>
                  <p className="mt-1">
                    <WarehouseBadge code={originWh} colorIndex={warehouses.find((warehouse) => warehouse.code === originWh)?.n} /> {pickupDate}
                  </p>
                </div>
                <Icon name="arrow" />
                <div>
                  <small className="muted">Destino</small>
                  <p className="mt-1">
                    <WarehouseBadge code={destWh} colorIndex={warehouses.find((warehouse) => warehouse.code === destWh)?.n} /> Muelle {selectedDock}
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
                        <td className="font-mono">{l.dest || <span className="danger">Sin ubicación</span>}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              {missingDest.length > 0 && (
                <p className="alert" role="alert">
                  Elige la ubicación de destino de {missingDest.join(", ")} en {destWh}: vuelve a artículos y pulsa «Editar».
                </p>
              )}
              <div className="flex justify-between">
                <Button onClick={() => setStep(1)}>Volver a artículos</Button>
                <Button
                  variant="primary"
                  disabled={totals.invalid || submitting || !canContinue || overCapacity || missingDest.length > 0 || !originWh || !destWh || originWh === destWh || !selectedDock || !carrier || !vehicleType}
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
                          dock: selectedDock,
                          vehicleType,
                          instructions: instructions ?? defaultInstructions,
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
                        if (saved) {
                          setLines([]);
                          setRemovedLine(null);
                          setDestinationOverrides({});
                          setInstructions(null);
                          setStep(0);
                          warehouseConsumer.clearTransferDraft();
                        }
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
        <div className="detail-layout mb-6">
          <div className="flex flex-col gap-6">
            <Panel title="Origen y destino">
              <div className="flex flex-wrap gap-8 p-5">
                <div>
                  <small className="muted">Sale de</small>
                  <p className="my-2">
                    <WarehouseBadge code={originWh} colorIndex={warehouses.find((warehouse) => warehouse.code === originWh)?.n} />
                  </p>
                  <small>{pickupDate}</small>
                </div>
                <Icon name="arrow" />
                <div>
                  <small className="muted">Llega a</small>
                  <p className="my-2">
                    <WarehouseBadge code={destWh} colorIndex={warehouses.find((warehouse) => warehouse.code === destWh)?.n} />
                  </p>
                  <small>Muelle {selectedDock}</small>
                </div>
              </div>
            </Panel>
            <div>
              <Panel title="Artículos" action={<Badge>{lines.length}</Badge>}>
                <p className="p-5 muted text-sm">
                  Artículos seleccionados para trasladar de {originWh} a{" "}
                  {destWh}
                </p>
                <label className="form-field px-5 pb-4">
                  Añadir artículo
                  <select
                    value=""
                    disabled={addableLines.length === 0}
                    onChange={(e) => handleAddLine(e.target.value)}
                  >
                    <option value="">
                      {addableLines.length ? "Elige un artículo con stock en el origen" : "No quedan artículos con stock en el origen"}
                    </option>
                    {addableLines.map((l) => (
                      <option key={l.sku} value={l.sku}>
                        {l.sku} · {l.name}
                      </option>
                    ))}
                  </select>
                </label>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Artículo</th>
                        <th>Cantidad a traspasar</th>
                        <th>Destino en {destWh}</th>
                        <th><span className="sr-only">Acciones</span></th>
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
                                aria-label={`Restar ${operationalPolicy.transferQuantityStep} a ${l.sku}`}
                                onClick={() => quantity(l.sku, l.qty - operationalPolicy.transferQuantityStep)}
                              >
                                <Icon name="minus" size={14} />
                              </button>
                              <input
                                aria-label={`Cantidad de ${l.sku}`}
                                aria-invalid={l.qty > l.avail || l.qty <= 0}
                                type="number"
                                min="1"
                                max={operationalPolicy.maxTransferQuantity}
                                value={l.qty}
                                onChange={(e) =>
                                  quantity(l.sku, Number(e.target.value))
                                }
                              />
                              <button
                                type="button"
                                aria-label={`Sumar ${operationalPolicy.transferQuantityStep} a ${l.sku}`}
                                onClick={() => quantity(l.sku, l.qty + operationalPolicy.transferQuantityStep)}
                              >
                                <Icon name="plus" size={14} />
                              </button>
                            </div>
                            {l.qty > l.avail ? (
                              <small className="danger">
                                Solo hay {l.avail} uds disponibles.
                              </small>
                            ) : l.qty <= 0 ? (
                              <small className="danger">
                                Introduce una cantidad mayor que cero.
                              </small>
                            ) : l.avail - l.qty < l.min ? (
                              <small className="warning">
                                {originWh} quedaría bajo mínimo.
                              </small>
                            ) : (
                              <small>
                                {Math.ceil(l.qty / l.pallet)} palés estimados
                              </small>
                            )}
                          </td>
                          <td>
                            {l.dest ? <code>{l.dest}</code> : <small className="danger">Sin ubicación: pulsa «Editar».</small>}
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
                <WarehouseBadge code={originWh} colorIndex={warehouses.find((warehouse) => warehouse.code === originWh)?.n} />
                <Icon name="arrow" />
                <WarehouseBadge code={destWh} colorIndex={warehouses.find((warehouse) => warehouse.code === destWh)?.n} />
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
                de {currentLines.length} {currentLines.length === 1 ? "artículo" : "artículos"}.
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
      <div className="mt-6">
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
                  <tr key={t.id}>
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
                          onClick={() => setPendingTransfer({ id: t.id, status: t.status })}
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
      </div>

      {pendingTransfer && confirmingTransfer && <OperationConfirmation
        key={`${pendingTransfer.id}:${pendingTransfer.status}`}
        title={pendingTransfer.status === "En tránsito" ? "Confirmar recepción" : "Confirmar recogida"}
        details={[
          { label: "Traspaso", value: confirmingTransfer.code },
          { label: "Origen", value: confirmingTransfer.origin },
          { label: "Destino", value: confirmingTransfer.destination },
          { label: "Transportista", value: confirmingTransfer.carrier },
          { label: "Líneas", value: String(confirmingTransfer.linesCount) },
        ]}
        lines={confirmingTransfer.lines ?? []}
        canConfirm={confirmingTransfer.status === pendingTransfer.status}
        onClose={() => setPendingTransfer(null)}
        onConfirm={() => warehouseConsumer.advanceTransferOrder(confirmingTransfer.id)}
      />}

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
                        qty: Math.max(0, Math.min(operationalPolicy.maxTransferQuantity, Math.trunc(editQty))),
                                              }
                    : l,
                ),
              );
              const newDest = editDest.trim();
              if (newDest) setDestinationOverrides({ ...destinationOverrides, [`${destWh}:${editingLine.sku}`]: newDest });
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
