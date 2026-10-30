import { useState } from "react";
import {
  Button,
  Badge,
  Icon,
  PageHeader,
  Panel,
  WarehouseBadge,
} from "@estiba/ui";
import { transferSeed, transferTotals } from "../transfer";
import {
  useWarehouse,
  runAction,
  advanceTransfer,
} from "../consumers/warehouse";

export function Transfer() {
  const { transfersList, items } = useWarehouse();
  const [lines, setLines] = useState(() => transferSeed.map((l) => ({ ...l }))),
    [message, setMessage] = useState(""),
    [step, setStep] = useState(1),
    [originWh, setOriginWh] = useState("BCN-02"),
    [destWh, setDestWh] = useState("MAD-01"),
    [carrier, setCarrier] = useState("Rhenus Logistics"),
    [pickupDate, setPickupDate] = useState(() =>
      new Date().toISOString().slice(0, 10),
    ),
    [dock, setDock] = useState("M-E1");

  const currentLines = lines.map((l) => ({
    ...l,
    avail:
      items.find((i) => i.sku === l.sku && i.warehouse === originWh)?.disp || 0,
  }));
  const [submitting, setSubmitting] = useState(false);
  const [advancingCode, setAdvancingCode] = useState<string | null>(null);
  const totals = transferTotals(currentLines);
  const quantity = (sku: string, qty: number) => {
    const validQty = Number.isFinite(qty)
      ? Math.max(0, Math.min(99999, Math.trunc(qty)))
      : 0;
    setLines(
      lines.map((l) =>
        l.sku === sku ? { ...l, qty: validQty } : l,
      ),
    );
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
                    <option value="BCN-02">
                      BCN-02 · Zona Franca (Barcelona)
                    </option>
                    <option value="VLC-03">
                      VLC-03 · Riba-roja (Valencia)
                    </option>
                    <option value="MAD-01">MAD-01 · Coslada (Madrid)</option>
                  </select>
                </label>
                <label className="form-field">
                  Almacén de destino (entrada)
                  <select
                    value={destWh}
                    onChange={(e) => setDestWh(e.target.value)}
                  >
                    <option value="MAD-01">MAD-01 · Coslada (Madrid)</option>
                    <option value="SVQ-04">
                      SVQ-04 · Dos Hermanas (Sevilla)
                    </option>
                    <option value="VLC-03">
                      VLC-03 · Riba-roja (Valencia)
                    </option>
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
                    <option value="M-E1">Muelle M-E1</option>
                    <option value="M-E2">Muelle M-E2</option>
                    <option value="M-E3">Muelle M-E3</option>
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
                    <option>Rhenus Logistics</option>
                    <option>DHL Supply Chain</option>
                    <option>Transportes Turia</option>
                    <option>Flota propia Norvia</option>
                  </select>
                </label>
                <label className="form-field">
                  Tipo de vehículo
                  <select defaultValue="Lona tautliner">
                    <option>Lona tautliner (hasta 33 palés)</option>
                    <option>Rígido plataforma (hasta 14 palés)</option>
                    <option>Frigorífico isotermo</option>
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
                      <th>Ubicación destino</th>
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
                    void runAction((d) => {
                      if (originWh === destWh)
                        throw Error("Elige almacenes diferentes.");
                      if (totals.invalid) throw Error("Revisa las cantidades.");
                      for (const line of lines) {
                        const item = d.items.find(
                          (i) => i.sku === line.sku && i.warehouse === originWh,
                        );
                        if (
                          !item ||
                          item.st === "blocked" ||
                          item.disp < line.qty
                        )
                          throw Error(
                            `Stock insuficiente o bloqueado: ${line.sku}`,
                          );
                        item.disp -= line.qty;
                        item.res += line.qty;
                      }
                      d.transfersList.unshift({
                        code: `TR-${crypto.randomUUID().slice(0, 8)}`,
                        origin: originWh,
                        destination: destWh,
                        status: "En preparación",
                        scheduledDate: pickupDate,
                        carrier,
                        pallets: totals.pallets,
                        units: totals.units,
                        linesCount: lines.length,
                        createdBy: "Usuario local",
                        lines: lines.map((l) => ({
                          sku: l.sku,
                          qty: l.qty,
                          location: l.dest,
                        })),
                      });
                    }, setMessage)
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
                              {l.mad} → {l.mad + l.qty} uds
                            </small>
                          </td>
                          <td>
                            <button
                              className="icon-button"
                              aria-label={`Quitar ${l.sku}`}
                              onClick={() =>
                                setLines(lines.filter((x) => x.sku !== l.sku))
                              }
                            >
                              <Icon name="close" />
                            </button>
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
                  lines.filter((l) => {
                    const item = items.find(
                      (i) => i.sku === l.sku && i.warehouse === destWh,
                    );
                    return item && item.disp + l.qty >= item.min;
                  }).length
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
                    ["En preparación", "En tránsito"].includes(t.status) ? (
                      <Button
                        disabled={advancingCode === t.code}
                        onClick={async () => {
                          if (advancingCode) return;
                          setAdvancingCode(t.code);
                          try {
                            await runAction(
                              (d) => advanceTransfer(d, t.code),
                              setMessage,
                            );
                          } finally {
                            setAdvancingCode(null);
                          }
                        }}
                      >
                        {t.status === "En preparación"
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
    </>
  );
}
