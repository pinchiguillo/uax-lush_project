"""Retenciones de lote (asignar, FEFO, liberar) y bloqueo o retirada de un lote.

Orden de bloqueo: retenciones, después ubicaciones, después filas de stock (por pk), después las
filas nuevas y, la última, la auditoría. Es el mismo que usa la ola de picking.
"""
from datetime import date

from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from catalog.models import Lot
from common.errors import DomainError
from organizations.services import audit

from .models import (
    AdjustmentReason, AdjustmentStatus, LotAssignment, MovementType, StockAdjustment, StockItem, StockStatus,
)
from .services import StockSvc


class LotSvc:
    def __init__(self, stock: StockSvc | None = None) -> None:
        self._stock = stock or StockSvc()

    # ------------------------------------------------------------- retenciones
    @transaction.atomic
    def assign(self, warehouse, lots, actor) -> list[LotAssignment]:
        items = StockItem.objects.in_warehouse(warehouse.pk).filter(lot__in=lots)
        return self._hold(items, "lot.assign", actor)

    @transaction.atomic
    def fefo(self, warehouses, actor) -> list[LotAssignment]:
        """Retiene, por producto y almacén, el lote que caduca antes. Un lote sin caducidad no entra."""
        items = StockItem.objects.filter(
            location__zone__warehouse__in=warehouses, lot__expires_at__isnull=False
        )

        def nearest(rows):
            best = {}
            for item in sorted(rows, key=lambda i: (i.lot.expires_at, i.pk)):
                best.setdefault((item.location.zone.warehouse_id, item.product_id), item.lot_id)
            return [i for i in rows if best[(i.location.zone.warehouse_id, i.product_id)] == i.lot_id]

        return self._hold(items, "lot.fefo", actor, pick=nearest)

    @transaction.atomic
    def release(self, assignment: LotAssignment, actor) -> LotAssignment:
        locked = LotAssignment.objects.select_for_update(of=("self",)).get(pk=assignment.pk)
        if locked.released_at is not None:
            raise DomainError("The hold is already released")
        item = self._lock_items(StockItem.objects.filter(pk=locked.stock_item_id))[0]
        self._free([locked], {item.pk: item})
        warehouse = item.location.zone.warehouse
        audit("lot.release", locked, actor, warehouse.organization, warehouse_id=warehouse.pk)
        return locked

    def open_holds(self, warehouse, product_ids) -> list[LotAssignment]:
        """Bloquea las retenciones abiertas de unos productos en un almacén (primer paso del orden de bloqueo)."""
        return list(
            LotAssignment.objects.select_for_update(of=("self",))
            .filter(released_at__isnull=True, stock_item__location__zone__warehouse=warehouse,
                    stock_item__product__in=product_ids)
            .order_by("pk")
        )

    def release_holds(self, holds: list[LotAssignment]) -> None:
        """Libera retenciones ya bloqueadas, con sus ubicaciones también bloqueadas por quien llama."""
        if holds:
            items = self._lock_items(StockItem.objects.filter(pk__in=[h.stock_item_id for h in holds]))
            self._free(holds, {i.pk: i for i in items})

    # ------------------------------------------------------- bloqueo y retirada
    @transaction.atomic
    def block(self, lot: Lot, warehouse, actor) -> Lot:
        items = self._lock_lot(lot, warehouse)
        for item in items:
            item.status = StockStatus.BLOCKED
            item.save(update_fields=["status"])
        audit("lot.block", lot, actor, warehouse.organization, warehouse_id=warehouse.pk)
        return lot

    @transaction.atomic
    def withdraw(self, lot: Lot, warehouse, actor) -> Lot:
        items = self._lock_lot(lot, warehouse)
        # Lo reservado por pedidos o traspasos no se puede retirar: antes hay que deshacer esas reservas.
        if any(item.reserved > 0 for item in items):
            raise DomainError("The lot has units reserved by orders or transfers")
        for item in items:
            if item.on_hand == 0:
                continue
            delta = -item.on_hand
            justification = f"Lot {lot.lot_code} withdrawn"
            movement = self._stock.adjust(item, delta, actor, justification, MovementType.ADJUSTMENT)
            StockAdjustment.objects.create(
                stock_item=item, delta=delta, reason=AdjustmentReason.EXPIRED, justification=justification,
                proposed_by=actor, approved_by=actor, status=AdjustmentStatus.APPROVED, movement=movement,
                decided_at=timezone.now(),
            )
        audit("lot.withdraw", lot, actor, warehouse.organization, warehouse_id=warehouse.pk)
        return lot

    # -------------------------------------------------------------- auxiliares
    def _hold(self, candidates, action, actor, pick=lambda rows: rows) -> list[LotAssignment]:
        today = date.today()
        candidates = candidates.sellable().filter(
            Q(lot__expires_at__isnull=True) | Q(lot__expires_at__gte=today)
        )
        locked = self._lock_items(candidates)
        # Se mira con las filas ya bloqueadas: una retención creada por otra petición ya está confirmada.
        held = set(LotAssignment.objects.filter(
            stock_item__in=locked, released_at__isnull=True).values_list("stock_item_id", flat=True))
        free = [i for i in locked if i.pk not in held and i.available > 0]
        chosen = pick(free)
        if not chosen:
            raise DomainError("There is no available stock to hold")
        holds = []
        for item in chosen:
            quantity = item.available
            item.reserve(quantity)
            item.save(update_fields=["reserved"])
            holds.append(LotAssignment.objects.create(stock_item=item, quantity=quantity, assigned_by=actor))
        # La auditoría bloquea AuditHead, así que va la última.
        for hold, item in zip(holds, chosen):
            warehouse = item.location.zone.warehouse
            audit(action, hold, actor, warehouse.organization, warehouse_id=warehouse.pk)
        return holds

    def _lock_lot(self, lot: Lot, warehouse) -> list[StockItem]:
        """Bloquea las retenciones del lote y todas sus filas en el almacén y las libera; devuelve las filas."""
        holds = list(
            LotAssignment.objects.select_for_update(of=("self",))
            .filter(released_at__isnull=True, stock_item__lot=lot, stock_item__location__zone__warehouse=warehouse)
            .order_by("pk")
        )
        items = self._lock_items(StockItem.objects.in_warehouse(warehouse.pk).filter(lot=lot))
        if not items:
            raise DomainError("The lot has no stock in the warehouse")
        self._free(holds, {i.pk: i for i in items})
        return items

    def _lock_items(self, items) -> list[StockItem]:
        """Las ubicaciones primero y después las filas, cada grupo por pk; las filas salen releídas."""
        self._stock._lock_locations(items.values_list("location_id", flat=True))
        return list(
            StockItem.objects.select_for_update(of=("self",))
            .select_related("location__zone__warehouse__organization", "product", "lot")
            .filter(pk__in=items.values("pk")).order_by("pk")
        )

    @staticmethod
    def _free(holds, items_by_pk) -> None:
        now = timezone.now()
        for hold in holds:
            item = items_by_pk[hold.stock_item_id]
            item.release(hold.quantity)
            item.save(update_fields=["reserved"])
            hold.released_at = now
            hold.save(update_fields=["released_at"])
