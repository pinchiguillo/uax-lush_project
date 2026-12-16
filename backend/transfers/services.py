"""Traspasos entre almacenes: reservan en origen, sacan al recoger y entran en destino al recibir."""
from django.db import transaction
from django.db.models import F, Sum
from rest_framework import serializers

from common.errors import DomainError, status_label
from inventory.models import ZERO, MovementType, StockItem, StockPolicy
from inventory.services import StockSvc
from organizations.services import audit

from .models import Transfer, TransferStatus


class TransferSvc:
    def __init__(self, stock: StockSvc | None = None) -> None:
        self._stock = stock or StockSvc()

    def validate_lines(self, transfer: Transfer) -> list[dict]:
        """Error si la línea supera el disponible en origen; aviso si deja el origen bajo su mínimo."""
        issues = []
        lines = list(transfer.lines.select_related("product"))
        products = {line.product_id for line in lines}
        # Una consulta por tabla y no dos por línea: el disponible de cada producto y su política en origen.
        available = dict(
            StockItem.objects.in_warehouse(transfer.source_warehouse_id).sellable().filter(product__in=products)
            .order_by().values("product").annotate(total=Sum(F("on_hand") - F("reserved"))).values_list("product", "total")
        )
        policies = {
            policy.product_id: policy
            for policy in StockPolicy.objects.filter(product__in=products, warehouse=transfer.source_warehouse_id)
        }
        for line in lines:
            free = available.get(line.product_id) or ZERO
            policy = policies.get(line.product_id)
            if line.quantity > free:
                issues.append({"line": line.uuid, "level": "error", "code": "exceeds_available"})
            elif policy and policy.is_below_min(free - line.quantity):
                issues.append({"line": line.uuid, "level": "warning", "code": "below_min"})
        return issues

    @transaction.atomic
    def confirm(self, transfer: Transfer, actor) -> Transfer:
        locked = self._locked(transfer, TransferStatus.DRAFT)
        products = locked.lines.values_list("product_id", flat=True)
        self._lock_locations(
            StockItem.objects.in_warehouse(locked.source_warehouse_id).filter(product__in=products)
            .values_list("location_id", flat=True)
        )
        for line in locked.lines.select_related("target_location__zone"):
            if line.target_location.zone.warehouse_id != locked.target_warehouse_id:
                raise DomainError(f"La ubicación {line.target_location.code} no está en el almacén de destino")
        issues = self.validate_lines(locked)
        if any(issue["level"] == "error" for issue in issues):
            raise serializers.ValidationError({"issues": issues})
        # shortcut: cada línea se reserva en una sola ubicación, se reparte entre varias cuando una línea supera a la mayor.
        for line in locked.lines.select_related("product").order_by("pk"):
            line.reserved_item = self._stock.reserve(
                warehouse=locked.source_warehouse, product=line.product, quantity=line.quantity
            )
            line.save(update_fields=["reserved_item"])
        return self._finish(locked, TransferStatus.CONFIRMED, "transfer.confirm", actor, locked.source_warehouse_id)

    @transaction.atomic
    def pick_up(self, transfer: Transfer, actor) -> Transfer:
        locked = self._locked(transfer, TransferStatus.CONFIRMED)
        self._lock_reserved(locked)
        for line in locked.lines.select_related("reserved_item").order_by("pk"):
            self._stock.consume_reserved(
                item=line.reserved_item, quantity=line.quantity, actor=actor, reference=locked.code,
                movement_type=MovementType.TRANSFER_OUT,
            )
        return self._finish(locked, TransferStatus.IN_TRANSIT, "transfer.pick_up", actor, locked.source_warehouse_id)

    @transaction.atomic
    def receive(self, transfer: Transfer, actor) -> Transfer:
        locked = self._locked(transfer, TransferStatus.IN_TRANSIT)
        # En orden de ubicación: dos recepciones a la vez no se interbloquean entre sí.
        for line in locked.lines.select_related("product", "reserved_item__lot", "target_location").order_by(
            "target_location_id", "pk"
        ):
            lot = line.reserved_item.lot
            self._stock.register_entry(
                warehouse=locked.target_warehouse, sku=line.product.sku, quantity=line.quantity,
                location=line.target_location, actor=actor, lot_code=lot.lot_code if lot else "",
                reference=locked.code, movement_type=MovementType.TRANSFER_IN,
            )
        return self._finish(locked, TransferStatus.RECEIVED, "transfer.receive", actor, locked.target_warehouse_id)

    @transaction.atomic
    def cancel(self, transfer: Transfer, actor) -> Transfer:
        locked = Transfer.objects.select_for_update(of=("self",)).select_related("source_warehouse").get(pk=transfer.pk)
        if locked.status not in (TransferStatus.DRAFT, TransferStatus.CONFIRMED):
            raise DomainError(f"El traspaso está en estado {status_label(locked.status)} y no se puede cancelar")
        if locked.status == TransferStatus.CONFIRMED:
            self._lock_reserved(locked)
            for line in locked.lines.select_related("reserved_item").order_by("pk"):
                self._stock.release(item=line.reserved_item, quantity=line.quantity)
        return self._finish(locked, TransferStatus.CANCELLED, "transfer.cancel", actor, locked.source_warehouse_id)

    # -------------------------------------------------------------- auxiliares
    def _lock_locations(self, ids) -> None:
        # Todas las ubicaciones de golpe y en orden de clave primaria: bloquearlas línea a línea
        # interbloquearía dos traspasos que las tocan en orden contrario (y sería un 500).
        self._stock._lock_locations(ids)

    def _lock_reserved(self, transfer: Transfer) -> None:
        self._lock_locations(
            transfer.lines.exclude(reserved_item=None).values_list("reserved_item__location_id", flat=True)
        )

    @staticmethod
    def _locked(transfer: Transfer, expected: str) -> Transfer:
        locked = (
            Transfer.objects.select_for_update(of=("self",))
            .select_related("source_warehouse", "target_warehouse").get(pk=transfer.pk)
        )
        if locked.status != expected:
            raise DomainError(f"El traspaso está en estado {status_label(locked.status)}, no {status_label(expected)}")
        return locked

    @staticmethod
    def _finish(transfer: Transfer, status: str, action: str, actor, warehouse_id: int) -> Transfer:
        transfer.status = status
        transfer.save(update_fields=["status"])
        # La auditoría bloquea AuditHead, así que va la última, después de los bloqueos de stock.
        audit(action, transfer, actor, transfer.organization, warehouse_id=warehouse_id)
        return transfer
