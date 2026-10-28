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
export function Transfer() {
  const [lines, setLines] = useState(() => transferSeed.map((l) => ({ ...l }))),
    [message, setMessage] = useState(""),
    [step, setStep] = useState(1);
  const totals = transferTotals(lines);
  const quantity = (sku: string, qty: number) =>
    setLines(
      lines.map((l) =>
        l.sku === sku ? { ...l, qty: Math.max(0, Math.min(99999, qty)) } : l,
      ),
    );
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
              onClick={() => setStep(i)}
              className={step === i ? "active" : ""}
            >
              <span>{i === 0 ? <Icon name="check" size={14} /> : i + 1}</span>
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
      {step !== 1 ? (
        <Panel
          title={
            ["Origen y destino", "Artículos", "Transporte", "Revisión"][step]
          }
        >
          <div className="p-6">
            <p>
              Esta etapa no tiene un diseño detallado en los archivos de
              referencia. El prototipo incluye la selección de artículos.
            </p>
            <Button className="mt-4" onClick={() => setStep(1)}>
              Volver a artículos
            </Button>
          </div>
        </Panel>
      ) : (
        <div className="detail-layout">
          <div>
            <Panel title="Origen y destino">
              <div className="flex flex-wrap gap-8 p-5">
                <div>
                  <small className="muted">Sale de</small>
                  <p className="my-2">
                    <WarehouseBadge code="BCN-02" /> Zona Franca, Barcelona
                  </p>
                  <small>Viernes 3 de octubre, recogida a las 10:00</small>
                </div>
                <Icon name="arrow" />
                <div>
                  <small className="muted">Llega a</small>
                  <p className="my-2">
                    <WarehouseBadge code="MAD-01" /> Coslada, Madrid
                  </p>
                  <small>Lunes 6 de octubre, muelle M-E1 reservado</small>
                </div>
              </div>
            </Panel>
            <div className="mt-5">
              <Panel title="Artículos" action={<Badge>{lines.length}</Badge>}>
                <p className="p-5 muted text-sm">
                  Sugeridos por estar bajo mínimo en MAD-01 con stock en BCN-02
                </p>
                <div className="table-scroll">
                  <table>
                    <thead>
                      <tr>
                        <th>Artículo</th>
                        <th>Cantidad a traspasar</th>
                        <th>Destino en MAD-01</th>
                        <th />
                      </tr>
                    </thead>
                    <tbody>
                      {lines.map((l) => (
                        <tr key={l.sku}>
                          <td>
                            <strong>{l.name}</strong>
                            <small className="font-mono">{l.sku}</small>
                            <small>
                              {l.avail} uds en BCN-02 · mín. {l.min}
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
                                BCN-02 quedaría bajo mínimo.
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
                <WarehouseBadge code="BCN-02" />
                <Icon name="arrow" />
                <WarehouseBadge code="MAD-01" />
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
                En MAD-01 cubre el mínimo de{" "}
                {lines.filter((l) => l.mad + l.qty >= l.madMin).length}{" "}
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
    </>
  );
}
