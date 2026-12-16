"""Ajustes de stock con aprobación: un operario propone y un responsable decide."""
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from alerts.models import Alert, AlertType, Severity
from common.errors import DomainError, status_label
from organizations.services import audit

from .models import AdjustmentStatus, StockAdjustment, StockItem
from .services import StockSvc


class AdjustmentSvc:
    def __init__(self, stock: StockSvc | None = None) -> None:
        self._stock = stock or StockSvc()

    @transaction.atomic
    def propose(
        self, *, item: StockItem, delta: Decimal, reason: str, justification: str, actor, organization,
        apply_now: bool = False,
    ) -> StockAdjustment:
        """Con apply_now (quien propone es responsable del almacén) se aplica en el acto."""
        warehouse = item.location.zone.warehouse
        if delta < 0 and -delta > item.on_hand - item.reserved:
            raise DomainError("No se puede retirar más que la cantidad sin reservar")
        if apply_now:
            # La ubicación se bloquea antes del alta: su KEY SHARE va después del bloqueo, no antes (orden de bloqueos).
            self._stock._lock_locations([item.location_id])
        adjustment = StockAdjustment.objects.create(
            stock_item=item, delta=delta, reason=reason, justification=justification, proposed_by=actor
        )
        if apply_now:
            return self._apply(adjustment, actor, organization, proposed=True)
        Alert.objects.create(
            warehouse=warehouse, alert_type=AlertType.ADJUSTMENT_PENDING_APPROVAL, severity=Severity.WARNING,
            target_ref=str(adjustment.uuid),
        )
        # La auditoría bloquea AuditHead hasta el commit, así que va la última.
        audit("adjustment.propose", adjustment, actor, organization, warehouse_id=warehouse.pk)
        return adjustment

    @transaction.atomic
    def approve(self, adjustment: StockAdjustment, actor, organization) -> StockAdjustment:
        return self._apply(self._proposed(adjustment), actor, organization)

    @transaction.atomic
    def reject(self, adjustment: StockAdjustment, actor, organization, reason: str) -> StockAdjustment:
        locked = self._proposed(adjustment)
        locked.status = AdjustmentStatus.REJECTED
        locked.rejection_reason = reason
        locked.decided_at = timezone.now()
        locked.save(update_fields=["status", "rejection_reason", "decided_at"])
        self._resolve_alert(locked)
        audit("adjustment.reject", locked, actor, organization, warehouse_id=self._warehouse_id(locked))
        return locked

    # -------------------------------------------------------------- auxiliares
    @staticmethod
    def _proposed(adjustment: StockAdjustment) -> StockAdjustment:
        locked = (
            StockAdjustment.objects.select_for_update(of=("self",))
            .select_related("stock_item__location__zone__warehouse").get(pk=adjustment.pk)
        )
        if locked.status != AdjustmentStatus.PROPOSED:
            raise DomainError(f"El ajuste ya está en estado {status_label(locked.status)}")
        return locked

    def _apply(self, adjustment: StockAdjustment, actor, organization, proposed: bool = False) -> StockAdjustment:
        # La auditoría bloquea AuditHead, así que va siempre la última: ubicación, fila y después AuditHead.
        movement = self._stock.adjust(adjustment.stock_item, adjustment.delta, actor, adjustment.justification)
        adjustment.status = AdjustmentStatus.APPROVED
        adjustment.approved_by = actor
        adjustment.movement = movement
        adjustment.decided_at = timezone.now()
        adjustment.save(update_fields=["status", "approved_by", "movement", "decided_at"])
        self._resolve_alert(adjustment)
        if proposed:
            audit("adjustment.propose", adjustment, actor, organization, warehouse_id=movement.warehouse_id)
        audit("adjustment.approve", adjustment, actor, organization, warehouse_id=movement.warehouse_id)
        return adjustment

    @staticmethod
    def _warehouse_id(adjustment: StockAdjustment) -> int:
        return adjustment.stock_item.location.zone.warehouse_id

    def _resolve_alert(self, adjustment: StockAdjustment) -> None:
        for alert in Alert.objects.filter(
            alert_type=AlertType.ADJUSTMENT_PENDING_APPROVAL, target_ref=str(adjustment.uuid), resolved_at__isnull=True
        ):
            alert.resolve()
