import { useState } from "react";
import { Button, Modal } from "../ui";
import { useWarehouse, warehouseConsumer, resolveWarehouse } from "../consumers/warehouse";

export function OperationForm({
  kind,
  scope,
  onClose,
}: {
  kind: "receipt" | "count";
  scope: string;
  onClose: () => void;
}) {
  const { warehouses, items, carriers, floorConfigByWarehouse } = useWarehouse();
  const [requestedWarehouse, setWarehouse] = useState(
    resolveWarehouse(warehouses, scope),
  );
  const warehouse = resolveWarehouse(warehouses, requestedWarehouse);
  const [today] = useState(() => new Date().toISOString().slice(0, 10));
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const docks = floorConfigByWarehouse[warehouse]?.inboundDocks ?? [];
  const warehouseSkus = [
    ...new Set(
      items.filter((i) => i.warehouse === warehouse).map((i) => i.sku),
    ),
  ];
  return (
    <Modal
      title={kind === "receipt" ? "Nueva recepción" : "Nuevo recuento"}
      onClose={onClose}
    >
      <form
        onSubmit={async (e) => {
          e.preventDefault();
          if (busy) return;
          const data = new FormData(e.currentTarget);
          setBusy(true);
          setError("");
          try {
            await warehouseConsumer.createOperation(kind, {
              warehouse: String(data.get("warehouse")),
              sku: String(data.get("sku")),
              qty: Number(data.get("qty")),
              supplier: String(data.get("supplier") || ""),
              dock: String(data.get("dock") || ""),
              asn: String(data.get("asn") || ""),
              carrier: String(data.get("carrier") || ""),
              date: String(data.get("date") || today),
            });
            onClose();
          } catch (err) {
            setError(
              err instanceof Error ? err.message : "No se pudo guardar.",
            );
          } finally {
            setBusy(false);
          }
        }}
      >
        <label className="form-field">
          Almacén
          <select
            name="warehouse"
            value={warehouse}
            onChange={(e) => setWarehouse(e.target.value)}
          >
            {warehouses.filter((w) => w.active !== false).map((w) => (
              <option key={w.code} value={w.code}>
                {w.code}
              </option>
            ))}
          </select>
        </label>
        <label className="form-field">
          SKU
          <select name="sku" key={warehouse} required>
            {warehouseSkus.map((sku) => (
              <option key={sku} value={sku}>{sku} · {items.find((i) => i.warehouse === warehouse && i.sku === sku)?.name}</option>
            ))}
          </select>
        </label>
        {/* Un recuento cuenta el pasillo del artículo: las cantidades se registran después. */}
        {kind === "receipt" && (
          <label className="form-field">
            Unidades recibidas
            <input name="qty" type="number" min={1} step="1" required />
          </label>
        )}
        {kind === "receipt" && (
          <>
            {[
              ["supplier", "Proveedor"],
              ["asn", "Albarán / ASN"],
            ].map(([name, label]) => (
              <label className="form-field" key={name}>
                {label}
                <input name={name} required />
              </label>
            ))}
            <label className="form-field">Muelle
              <select name="dock" required key={warehouse}>
                {docks.map((dock) => <option key={dock}>{dock}</option>)}
              </select>
            </label>
            <label className="form-field">Transportista
              <select name="carrier" required>{carriers.map((carrier) => <option key={carrier}>{carrier}</option>)}</select>
            </label>
            <label className="form-field">
              Fecha prevista
              <input
                name="date"
                type="date"
                defaultValue={today}
                required
              />
            </label>
          </>
        )}
        {kind === "receipt" && !docks.length && (
          <p role="alert" className="danger">Este almacén no tiene muelles de entrada.</p>
        )}
        {error && (
          <p role="alert" className="danger">
            {error}
          </p>
        )}
        <Button type="submit" variant="primary" disabled={busy || !warehouse || !warehouseSkus.length || (kind === "receipt" && !docks.length)}>
          {busy ? "Guardando…" : "Guardar"}
        </Button>
      </form>
    </Modal>
  );
}
