"""Recepciones: confirmar crea el stock de cada línea y una incidencia la deja sin confirmar."""
from django.db import transaction
from django.utils import timezone

from common.errors import DomainError
from inventory.services import StockSvc
from organizations.services import audit

from .models import INCIDENT_REASON_MAX_LENGTH, Reception, ReceptionStatus


class ReceptionSvc:
    def __init__(self, stock: StockSvc | None = None) -> None:
        self._stock = stock or StockSvc()

    @transaction.atomic
    def confirm(self, reception: Reception, lines: list[dict], actor) -> Reception:
        """`lines`: [{line, received_qty, lot_code, expires_at, putaway_location}]. Las de cantidad 0 se saltan."""
        locked = self._expected(reception)
        seen = set()
        for entry in lines:
            line = entry["line"]
            if line.reception_id != locked.pk or line.pk in seen:
                raise DomainError("Cada línea debe pertenecer a la recepción, una sola vez")
            seen.add(line.pk)
        # Todas las ubicaciones de golpe y antes que cualquier lote: register_entry puede bloquear el
        # lote, y no debe hacerlo mientras quede sin bloquear la ubicación de una línea posterior.
        self._stock._lock_locations([e["putaway_location"].pk for e in lines if e["received_qty"]])
        for entry in sorted(lines, key=lambda e: e["putaway_location"].pk):
            if entry["received_qty"] == 0:
                continue
            line = entry["line"]
            self._stock.register_entry(
                warehouse=locked.warehouse, sku=line.product.sku, quantity=entry["received_qty"],
                location=entry["putaway_location"], actor=actor, lot_code=entry["lot_code"],
                expires_at=entry["expires_at"], reference=locked.code,
            )
            line.received_qty = entry["received_qty"]
            line.lot_code = entry["lot_code"]
            line.expires_at = entry["expires_at"]
            line.putaway_location = entry["putaway_location"]
            line.save(update_fields=["received_qty", "lot_code", "expires_at", "putaway_location"])
        locked.status = ReceptionStatus.RECEIVED
        locked.received_at = timezone.now()
        locked.received_by = actor
        locked.save(update_fields=["status", "received_at", "received_by"])
        # La auditoría bloquea AuditHead, así que va la última, después de los bloqueos de stock.
        audit("reception.confirm", locked, actor, locked.warehouse.organization, warehouse_id=locked.warehouse_id)
        return locked

    @transaction.atomic
    def report_incident(self, reception: Reception, reason: str, actor) -> Reception:
        if len(reason) > INCIDENT_REASON_MAX_LENGTH:
            raise DomainError(f"El motivo de la incidencia no puede pasar de {INCIDENT_REASON_MAX_LENGTH} caracteres")
        locked = self._expected(reception)
        locked.status = ReceptionStatus.INCIDENT
        locked.incident_reason = reason
        locked.save(update_fields=["status", "incident_reason"])
        audit("reception.incident", locked, actor, locked.warehouse.organization, warehouse_id=locked.warehouse_id)
        return locked

    @staticmethod
    def _expected(reception: Reception) -> Reception:
        locked = Reception.objects.select_for_update(of=("self",)).select_related("warehouse").get(pk=reception.pk)
        if locked.status != ReceptionStatus.EXPECTED:
            raise DomainError(f"La recepción ya está {locked.status}")
        return locked
