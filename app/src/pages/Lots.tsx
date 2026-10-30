import { useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import {
  Badge,
  Button,
  Empty,
  Icon,
  Kpi,
  PageHeader,
  SearchInput,
  WarehouseBadge,
  downloadCsv,
} from "@estiba/ui";
import {
  useWarehouse,
  runAction,
  assignLot,
  blockOrWithdrawLot,
  normalizeSearch,
} from "../consumers/warehouse";
import { ActionModal, StatusTabs } from "../components";
import type { BadgeTone, LotStatus } from "../types";

const statusMeta: Record<LotStatus, { label: string; tone: BadgeTone }> = {
  urgent: { label: "Caduca ≤ 7 días", tone: "warning" },
  warning: { label: "Caduca ≤ 30 días", tone: "neutral" },
  ok: { label: "Vigente", tone: "success" },
  blocked: { label: "Caducado / Bloqueado", tone: "danger" },
};

export function Lots() {
  const { lots, warehouses } = useWarehouse();
  const [params] = useSearchParams();
  const requestedScope = params.get("warehouse");
  const scope = warehouses.some((w) => w.code === requestedScope)
    ? requestedScope!
    : "all";

  const [q, setQ] = useState("");
  const [tab, setTab] = useState<"all" | "expiring" | "cold" | "blocked">(
    "all",
  );
  const [selectedLot, setSelectedLot] = useState(lots[0]?.lot || "");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  const scopedLots = lots.filter(
    (l) => scope === "all" || l.warehouse === scope,
  );
  const rows = scopedLots.filter(
    (l) =>
      (tab === "all" ||
        (tab === "expiring" &&
          (l.status === "urgent" || l.status === "warning")) ||
        (tab === "cold" && l.coldChain) ||
        (tab === "blocked" && l.status === "blocked")) &&
      normalizeSearch(
        `${l.lot} ${l.sku} ${l.itemName} ${l.location} ${l.supplier}`,
      ).includes(normalizeSearch(q)),
  );
  const selected = rows.find((l) => l.lot === selectedLot) || rows[0];

  return (
    <>
      <PageHeader
        title="Lotes y caducidad"
        subtitle={
          scope === "all"
            ? "Control FEFO (primero en caducar, primero en salir) y trazabilidad sanitaria"
            : `Control de lotes en ${scope}`
        }
      >
        <Button
          icon="download"
          onClick={() =>
            downloadCsv("lotes-caducidad.csv", [
              [
                "Lote",
                "SKU",
                "Artículo",
                "Almacén",
                "Ubicación",
                "Cantidad",
                "Caducidad",
                "Días restantes",
              ],
              ...rows.map((l) => [
                l.lot,
                l.sku,
                l.itemName,
                l.warehouse,
                l.location,
                String(l.qty),
                l.expiryDate,
                String(l.daysLeft),
              ]),
            ])
          }
        >
          Exportar
        </Button>
        <Button
          variant="primary"
          disabled={busy}
          onClick={async () => {
            if (busy) return;
            setBusy(true);
            try {
              await runAction((d) => {
                const candidates = d.lots
                  .filter(
                    (l) =>
                      (scope === "all" || l.warehouse === scope) &&
                      l.status !== "blocked" &&
                      l.daysLeft >= 0 &&
                      l.qty > l.reserved,
                  )
                  .sort((a, b) => a.daysLeft - b.daysLeft);
                if (!candidates.length)
                  throw Error("No hay lotes pendientes de asignar.");
                let assignedCount = 0;
                for (const l of candidates) {
                  const item = d.items.find(
                    (i) => i.sku === l.sku && i.warehouse === l.warehouse,
                  );
                  const needed = l.qty - l.reserved;
                  if (item && item.st !== "blocked" && item.disp >= needed) {
                    assignLot(d, l.lot);
                    assignedCount++;
                  }
                }
                if (assignedCount === 0)
                  throw Error(
                    "No hay stock disponible suficiente para los lotes candidatos.",
                  );
              }, setNotice);
            } finally {
              setBusy(false);
            }
          }}
        >
          Priorizar salida FEFO
        </Button>
      </PageHeader>

      <div className="kpi-grid">
        <Kpi
          label="Caducan en ≤ 7 días"
          value={String(
            scopedLots.filter((l) => l.daysLeft >= 0 && l.daysLeft <= 7).length,
          )}
          note="En los almacenes seleccionados"
          warning
        />
        <Kpi
          label="Caducan en 8–30 días"
          value={String(
            scopedLots.filter((l) => l.daysLeft > 7 && l.daysLeft <= 30).length,
          )}
          note="En los almacenes seleccionados"
          warning
        />
        <Kpi
          label="Lotes bloqueados"
          value={String(
            scopedLots.filter((l) => l.status === "blocked").length,
          )}
          note="En los almacenes seleccionados"
          warning
        />
        <Kpi
          label="Unidades asignadas a picking"
          value={String(scopedLots.reduce((n, l) => n + l.reserved, 0))}
          note="En los almacenes seleccionados"
        />
      </div>

      <div className="detail-layout">
        <section className="panel">
          <StatusTabs
            active={tab}
            onChange={setTab}
            tabs={[
              { key: "all", label: "Todos", count: scopedLots.length },
              {
                key: "expiring",
                label: "Próximos a caducar",
                count: scopedLots.filter(
                  (l) => l.status === "urgent" || l.status === "warning",
                ).length,
              },
              {
                key: "cold",
                label: "Cámara de frío",
                count: scopedLots.filter((l) => l.coldChain).length,
              },
              {
                key: "blocked",
                label: "Bloqueados",
                count: scopedLots.filter((l) => l.status === "blocked").length,
              },
            ]}
          />
          <div className="toolbar">
            <SearchInput
              value={q}
              onChange={setQ}
              placeholder="Buscar lote, artículo, SKU o proveedor"
            />
          </div>
          <div className="table-scroll">
            <table>
              <thead>
                <tr>
                  <th>Lote</th>
                  <th>Artículo</th>
                  <th>Ubicación</th>
                  <th>Disponible</th>
                  <th>Caducidad</th>
                  <th>Estado</th>
                </tr>
              </thead>
              <tbody>
                {rows.map((l) => (
                  <tr
                    key={l.lot}
                    className={selected?.lot === l.lot ? "selected-row" : ""}
                  >
                    <td>
                      <button
                        type="button"
                        className="text-left"
                        onClick={() => setSelectedLot(l.lot)}
                      >
                        <strong className="font-mono">{l.lot}</strong>
                        <small>{l.supplier}</small>
                      </button>
                    </td>
                    <td>
                      <strong>{l.itemName}</strong>
                      <small className="font-mono">
                        {l.sku} · {l.category}
                      </small>
                    </td>
                    <td>
                      <WarehouseBadge code={l.warehouse} />{" "}
                      <span className="font-mono">{l.location}</span>
                      <small>{l.zone}</small>
                    </td>
                    <td>
                      <strong>{l.qty} uds</strong>
                      <small>{l.reserved} reservadas</small>
                    </td>
                    <td>
                      <strong>{l.expiryDate}</strong>
                      <small
                        className={
                          l.daysLeft < 0
                            ? "danger"
                            : l.daysLeft <= 7
                              ? "warning"
                              : ""
                        }
                      >
                        {l.daysLeft < 0
                          ? `Vencido hace ${Math.abs(l.daysLeft)} días`
                          : `Quedan ${l.daysLeft} días`}
                      </small>
                    </td>
                    <td>
                      <Badge tone={statusMeta[l.status].tone}>
                        {statusMeta[l.status].label}
                      </Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {rows.length === 0 && <Empty />}
          <div className="table-footer">
            <span>
              {rows.length} lotes mostrados · Ordenados por fecha de caducidad
            </span>
          </div>
        </section>

        {selected && (
          <aside className="panel detail-pane" aria-label="Detalle de lote">
            <div className="panel-heading">
              <div>
                <h2>{selected.lot}</h2>
                <small className="font-mono subtle">{selected.sku}</small>
              </div>
              <Badge tone={statusMeta[selected.status].tone}>
                {statusMeta[selected.status].label}
              </Badge>
            </div>
            <div className="detail-body">
              <p className="font-semibold">{selected.itemName}</p>
              <p className="detail-label mt-1">
                Proveedor: {selected.supplier}
              </p>

              <section>
                <h3>Estado de conservación</h3>
                <dl className="mt-3 space-y-3">
                  <div className="flex justify-between">
                    <dt className="muted">Almacén y zona</dt>
                    <dd>
                      <WarehouseBadge code={selected.warehouse} />{" "}
                      {selected.zone}
                    </dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Ubicación</dt>
                    <dd className="font-mono">{selected.location}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Entrada del lote</dt>
                    <dd>{selected.receivedDate}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Fecha de caducidad</dt>
                    <dd className="font-semibold">{selected.expiryDate}</dd>
                  </div>
                  <div className="flex justify-between">
                    <dt className="muted">Cadena de frío</dt>
                    <dd>
                      {selected.coldChain
                        ? "Sí · Controlada (2 °C – 6 °C)"
                        : "Ambiente seco"}
                    </dd>
                  </div>
                </dl>
              </section>

              {selected.daysLeft <= 7 && selected.daysLeft >= 0 && (
                <p className="alert">
                  Este lote caduca en {selected.daysLeft} días. Debe asignarse a
                  las próximas órdenes de picking antes que cualquier otro lote.
                </p>
              )}

              <div className="flex flex-wrap gap-2 mt-4">
                <Button
                  variant="primary"
                  disabled={busy}
                  onClick={async () => {
                    if (busy) return;
                    setBusy(true);
                    try {
                      await runAction((d) => {
                        assignLot(d, selected.lot);
                      }, setNotice);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  Asignar a picking hoy
                </Button>
                <Button
                  disabled={busy}
                  onClick={async () => {
                    if (busy) return;
                    setBusy(true);
                    try {
                      await runAction((d) => {
                        blockOrWithdrawLot(d, selected.lot);
                      }, setNotice);
                    } finally {
                      setBusy(false);
                    }
                  }}
                >
                  {selected.status === "blocked"
                    ? "Gestionar retirada"
                    : "Bloquear lote"}
                </Button>
                <Link
                  className="text-link mt-2"
                  to={`/map?warehouse=${selected.warehouse}&location=${selected.location}`}
                >
                  Ver ubicación en el mapa <Icon name="arrow" size={14} />
                </Link>
              </div>
            </div>
          </aside>
        )}
      </div>

      <ActionModal notice={notice} onClose={() => setNotice("")} />
    </>
  );
}
