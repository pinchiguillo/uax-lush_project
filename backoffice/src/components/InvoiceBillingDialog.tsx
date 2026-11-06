import { Link } from "react-router-dom";
import { useBackoffice } from "../consumers/backoffice";
import { isBillingComplete } from "../consumers/organizationForm";
import { invoicePill } from "../consumers/status";
import type { InvoiceRecord } from "../types";
import { BillingDetailsList } from "./BillingDetailsList";
import { EsDialog, EsOrgContext } from "./es";
import { eur } from "./helpers";
import { EsIcon } from "./icons";

export function InvoiceBillingDialog({
  invoice,
  onClose,
}: {
  invoice: InvoiceRecord;
  onClose: () => void;
}) {
  const { organizations } = useBackoffice();
  const org = organizations.find((o) => o.id === invoice.orgId);
  const complete = org ? isBillingComplete(org.billingDetails) : false;

  return (
    <EsDialog
      title="Datos de facturación"
      describedBy="ib-desc"
      onClose={onClose}
      footer={
        <>
          <button className="es-btn es-btn--ghost" type="button" onClick={onClose}>
            Cerrar
          </button>
          <Link className="es-btn es-btn--primary" to={`/organizations/${invoice.orgId}`}>
            <EsIcon name="edit" />
            Editar en la ficha
          </Link>
        </>
      }
    >
      <div style={{ display: "flex", flexDirection: "column", gap: 16 }}>
        <EsOrgContext name={org?.name ?? invoice.org} id={invoice.orgId} />
        <p
          id="ib-desc"
          className="body-sm"
          style={{
            display: "flex",
            flexWrap: "wrap",
            alignItems: "center",
            gap: "4px 8px",
            margin: 0,
          }}
        >
          <span>Factura</span>
          <span className="es-code es-code--plain">{invoice.code}</span>
          <span>del {invoice.date}, {eur(invoice.amount)}</span>
          <span className={invoicePill[invoice.status]}>{invoice.status}</span>
        </p>
        {org ? (
          <>
            {!complete && (
              <div className="es-alert es-alert--warning" role="note">
                <EsIcon name="warning" />
                <div className="es-alert__body">
                  <span className="es-alert__title">Faltan datos</span>
                  <span className="es-alert__text">
                    Complétalos en la ficha para poder emitir facturas con sus datos fiscales.
                  </span>
                </div>
              </div>
            )}
            <BillingDetailsList details={org.billingDetails} className="bo-dialog-dl" />
          </>
        ) : (
          <div className="es-alert es-alert--danger" role="alert">
            <EsIcon name="alert" />
            <div className="es-alert__body">
              <span className="es-alert__text">
                No encontramos la organización de esta factura.
              </span>
            </div>
          </div>
        )}
      </div>
    </EsDialog>
  );
}
