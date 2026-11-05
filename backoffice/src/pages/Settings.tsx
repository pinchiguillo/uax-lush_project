import { useState } from "react";
import {
  useBrand,
  Badge,
  Button,
  PageHeader,
  Panel,
} from "@estiba/ui";
import { useBackoffice, backofficeConsumer } from "../consumers/backoffice";
import { ActionModal, StatusTabs } from "../components";

export function Settings() {
  const brand = useBrand();
  const { platformPlans, platformSettings } = useBackoffice();
  const [tab, setTab] = useState<
    "plans" | "billing" | "security" | "notifications"
  >("plans");
  const [notice, setNotice] = useState("");

  return (
    <>
      <PageHeader
        title="Ajustes de la plataforma"
        subtitle={`Parámetros globales de planes, cobros, sesiones de soporte y seguridad de ${brand.name}`}
      >
        <Button
          variant="primary"
          onClick={() =>
            setNotice(
              "Los ajustes globales de la plataforma están en modo vista previa y se guardarán cuando se conecte la API de configuración.",
            )
          }
        >
          Guardar cambios
        </Button>
      </PageHeader>

      <div className="panel mb-6">
        <StatusTabs
          active={tab}
          onChange={setTab}
          tabs={[
            {
              key: "plans",
              label: "Planes y límites",
              count: platformPlans.length,
            },
            { key: "billing", label: "Política de cobros" },
            { key: "security", label: "Soporte y seguridad" },
            { key: "notifications", label: "Correo y proveedores" },
          ]}
        />
      </div>

      {tab === "plans" && (
        <div className="space-y-6">
          <Panel title="Catálogo de planes comerciales">
            <div className="table-scroll">
              <table>
                <thead>
                  <tr>
                    <th>Plan</th>
                    <th>Cuota mensual</th>
                    <th>Máx. almacenes</th>
                    <th>Máx. personas</th>
                    <th>Días de prueba</th>
                    <th>Nivel de soporte</th>
                    <th>Clientes activos</th>
                  </tr>
                </thead>
                <tbody>
                  {platformPlans.map((p) => (
                    <tr key={p.name}>
                      <td>
                        <strong>{p.name}</strong>
                      </td>
                      <td>
                        <strong>{p.monthlyEur} €</strong> <small>+ IVA</small>
                      </td>
                      <td>{p.maxWarehouses} almacenes</td>
                      <td>{p.maxPeople} personas</td>
                      <td>{p.trialDays} días</td>
                      <td>{p.supportSla}</td>
                      <td>
                        <Badge tone="success">{p.activeOrgs} activas</Badge>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="table-footer">
              <span>
                El aviso «Cerca del límite» se activa en el panel cuando una
                organización alcanza el 90 % de sus almacenes o personas
              </span>
            </div>
          </Panel>
        </div>
      )}

      {tab === "billing" && (
        <div className="split-layout">
          <Panel title="Calendario de reintentos y suspensión">
            <div className="p-6 space-y-4">
              <p className="muted text-sm">
                Define cómo actúa {brand.name} cuando falla el cargo mensual de
                una factura emitida.
              </p>
              <div className="grid grid-cols-2 gap-4">
                <label className="form-field">
                  Máximo de intentos por factura
                  <input
                    type="number"
                    defaultValue={platformSettings.maxInvoiceAttempts}
                  />
                </label>
                <label className="form-field">
                  Días entre reintentos automáticos
                  <input defaultValue={platformSettings.retryDays} />
                </label>
              </div>
              <div className="grid grid-cols-2 gap-4">
                <label className="form-field">
                  Paso a estado «Suspendida»
                  <input defaultValue="Tras el 4.º intento fallido (día 21)" />
                </label>
                <label className="form-field">
                  Paso automático a «Baja»
                  <input defaultValue="30 días después de la suspensión" />
                </label>
              </div>
              <p className="alert">
                Durante la suspensión la organización conserva acceso de solo
                consulta a su inventario y facturas para facilitar la
                regularización.
              </p>
            </div>
          </Panel>
          <Panel title="Impuestos y numeración">
            <div className="p-6 space-y-4">
              <label className="form-field">
                Serie de facturación activa
                <input
                  defaultValue={platformSettings.invoiceSeries}
                  className="font-mono"
                />
              </label>
              <label className="form-field">
                Tipo de IVA por defecto (España peninsular)
                <input defaultValue={platformSettings.defaultVat} />
              </label>
              <label className="form-field">
                Pasarela de cobros (tarjetas y SEPA)
                <input disabled value="Pendiente de conexión en backend" />
              </label>
            </div>
          </Panel>
        </div>
      )}

      {tab === "security" && (
        <div className="split-layout">
          <Panel title="Reglas de sesiones de soporte">
            <div className="p-6 space-y-5">
              <label className="form-field">
                Duración predeterminada al entrar como soporte
                <select
                  value={platformSettings.defaultSupportDuration}
                  onChange={(e) =>
                    void backofficeConsumer.updatePlatformSettings({
                      defaultSupportDuration: e.target.value,
                    })
                  }
                >
                  <option value="15">15 minutos</option>
                  <option value="30">30 minutos (recomendado)</option>
                  <option value="60">1 hora (máximo permitido)</option>
                </select>
              </label>
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={platformSettings.requireTicket}
                  onChange={(e) =>
                    void backofficeConsumer.updatePlatformSettings({
                      requireTicket: e.target.checked,
                    })
                  }
                />
                <span>
                  Exigir motivo y referencia de ticket (p. ej.{" "}
                  <code className="font-mono">SOP-2291</code>) antes de abrir
                  una sesión o restablecer 2FA.
                </span>
              </label>
              <label className="check-field">
                <input
                  type="checkbox"
                  checked={platformSettings.requireDualAuth}
                  onChange={(e) =>
                    void backofficeConsumer.updatePlatformSettings({
                      requireDualAuth: e.target.checked,
                    })
                  }
                />
                <span>
                  Requerir autorización de otra persona con rol{" "}
                  <strong>Soporte avanzado</strong> para permitir cambios
                  durante la sesión.
                </span>
              </label>
            </div>
          </Panel>
          <Panel title="Auditoría y retención">
            <div className="p-6 space-y-4">
              <div>
                <h3>Inmutabilidad del registro</h3>
                <p className="muted text-sm mt-1">
                  Los eventos de Auditoría se almacenan en modo solo-escritura
                  (append-only) y se muestran también en el historial de
                  actividad de la organización cliente.
                </p>
              </div>
              <div className="pt-3 border-t border-line">
                <p className="detail-label">Caducidad de enlaces de contraseña</p>
                <p className="font-semibold mt-1">
                  30 minutos (un solo uso, revoca sesiones activas al guardar)
                </p>
              </div>
            </div>
          </Panel>
        </div>
      )}

      {tab === "notifications" && (
        <Panel title="Proveedores de identidad, correo y estado del sistema">
          <div className="p-5 space-y-4">
            {[
              [
                "API Django + Postgres 17",
                "Servicio principal de negocio y persistencia (/health y /version activos).",
                "Operativo",
                "success",
              ],
              [
                "Correo transaccional (verificación y recuperación)",
                "Envío de enlaces de alta, invitaciones y avisos de cobro fallido.",
                "Simulado en demo",
                "neutral",
              ],
              [
                "Acceso federado OAuth (Google / Microsoft)",
                "Inicio de sesión único para organizaciones cliente.",
                "Pendiente de credenciales",
                "warning",
              ],
            ].map(([name, desc, status, tone]) => (
              <div
                key={name}
                className="flex flex-wrap justify-between items-center gap-4 pb-4 border-b border-line"
              >
                <div>
                  <h3>{name}</h3>
                  <p className="muted text-sm mt-1">{desc}</p>
                </div>
                <Badge tone={tone as "success" | "neutral" | "warning"}>
                  {status}
                </Badge>
              </div>
            ))}
          </div>
        </Panel>
      )}

      <ActionModal notice={notice} onClose={() => setNotice("")} />
    </>
  );
}
