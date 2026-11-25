import type { ReactNode } from "react";
import { billingAddress } from "../consumers/organizationForm";
import type { BillingDetails } from "../types";

export const missingLabel = "Sin completar";

const value = (text: string, render?: (text: string) => ReactNode) =>
  text.trim() ? (
    (render?.(text) ?? text)
  ) : (
    <span className="bo-missing">{missingLabel}</span>
  );

export function BillingDetailsList({
  details,
  className,
}: {
  details: BillingDetails;
  className: string;
}) {
  const hasAddress = [
    details.address,
    details.postalCode,
    details.city,
    details.province,
  ].every((part) => part.trim());
  return (
    <dl className={className}>
      <dt>Razón social</dt>
      <dd>{value(details.legalName)}</dd>
      <dt>CIF</dt>
      <dd>
        {value(details.cif, (cif) => (
          <span className="es-code es-code--plain" style={{ color: "var(--ink)" }}>
            {cif}
          </span>
        ))}
      </dd>
      <dt>Dirección fiscal</dt>
      <dd>{value(hasAddress ? billingAddress(details) : "")}</dd>
      <dt>Correo</dt>
      <dd style={{ overflowWrap: "anywhere" }}>{value(details.email)}</dd>
      <dt>Forma de pago</dt>
      <dd>{value(details.paymentMethod)}</dd>
    </dl>
  );
}
