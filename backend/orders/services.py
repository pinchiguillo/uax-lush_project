"""Ciclo de vida del pedido: PENDING -> PICKING -> PACKED -> SHIPPED, o CANCELLED desde PENDING o PICKING."""
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from common.errors import DomainError, status_label
from inventory.lots import LotSvc
from inventory.models import StockItem
from inventory.services import StockSvc
from organizations.services import audit, audit_many

from .models import Order, OrderLine, OrderStatus


class OrderService:
    def __init__(self, stock: StockSvc | None = None) -> None:
        self._stock = stock or StockSvc()
        self._lots = LotSvc(self._stock)

    @transaction.atomic
    def launch_picking_wave(self, warehouse, order_uuids, actor) -> list[Order]:
        """Reserva todas las líneas de los pedidos o ninguna: un fallo deshace la ola entera."""
        wanted = set(order_uuids)
        orders = list(
            Order.objects.select_for_update(of=("self",)).select_related("organization")
            .filter(uuid__in=wanted, warehouse=warehouse).order_by("pk")
        )
        if len(orders) != len(wanted):
            raise DomainError("Algunos pedidos no existen en el almacén")
        not_pending = [str(o.uuid) for o in orders if o.status != OrderStatus.PENDING]
        if not_pending:
            raise DomainError(f"Pedidos que no están PENDING: {not_pending}")
        lines = list(OrderLine.objects.filter(order__in=orders).select_related("product").order_by("order_id", "pk"))
        # Las retenciones de lote de esos productos van antes que las ubicaciones (orden de bloqueo)
        # y se liberan una vez bloqueadas, para que la ola pueda reservar esas unidades.
        holds = self._lots.open_holds(warehouse, {l.product_id for l in lines})
        # Todas las ubicaciones candidatas de golpe y en orden de pk, antes de reservar nada.
        self._stock._lock_locations(
            StockItem.objects.in_warehouse(warehouse.pk).filter(product__in={l.product_id for l in lines})
            .values_list("location_id", flat=True)
        )
        self._lots.release_holds(holds)
        for line in lines:
            line.reserved_item = self._stock.reserve(warehouse=warehouse, product=line.product, quantity=line.quantity)
            line.save(update_fields=["reserved_item"])
        for order in orders:
            order.status = OrderStatus.PICKING
            order.save(update_fields=["status"])
        # La auditoría bloquea AuditHead, así que va la última y de una vez para toda la ola.
        audit_many("order.wave", [(o, o.warehouse_id) for o in orders], actor, orders[0].organization)
        return orders

    @transaction.atomic
    def confirm_picking(self, order: Order, picked: dict[str, Decimal], actor) -> Order:
        locked = self._locked(order, OrderStatus.PICKING)
        lines = {str(line.uuid): line for line in locked.lines.all()}
        unknown = sorted(picked.keys() - lines.keys())
        if unknown:
            raise DomainError(f"Líneas desconocidas: {unknown}")
        for key, qty in picked.items():
            if not 0 <= qty <= lines[key].quantity:
                raise DomainError(f"Línea {key}: la cantidad preparada debe estar entre 0 y {lines[key].quantity}")
            lines[key].picked_qty = qty
        OrderLine.objects.bulk_update(lines.values(), ["picked_qty"])
        return self._finish(locked, OrderStatus.PICKING, "order.picking", actor)

    @transaction.atomic
    def pack(self, order: Order, actor) -> Order:
        locked = self._locked(order, OrderStatus.PICKING)
        if not locked.ready_for_dispatch():
            raise DomainError("Todas las líneas deben estar preparadas del todo antes de embalar")
        locked.lines.update(packed=True)
        return self._finish(locked, OrderStatus.PACKED, "order.pack", actor)

    @transaction.atomic
    def ship(self, order: Order, tracking_reference: str, actor) -> Order:
        locked = self._locked(order, OrderStatus.PACKED)
        lines = self._lock_reserved(locked)
        for line in lines:
            self._stock.consume_reserved(
                item=line.reserved_item, quantity=line.quantity, actor=actor, reference=locked.code
            )
        # Sin referencia se conserva la que ya tuviera el pedido.
        locked.tracking_reference = tracking_reference or locked.tracking_reference
        locked.shipped_at = timezone.now()
        return self._finish(locked, OrderStatus.SHIPPED, "order.ship", actor, ["tracking_reference", "shipped_at"])

    @transaction.atomic
    def cancel(self, order: Order, actor) -> Order:
        locked = self._locked(order, OrderStatus.PENDING, OrderStatus.PICKING)
        if locked.status == OrderStatus.PICKING:
            for line in self._lock_reserved(locked):
                self._stock.release(item=line.reserved_item, quantity=line.quantity)
        return self._finish(locked, OrderStatus.CANCELLED, "order.cancel", actor)

    # -------------------------------------------------------------- auxiliares
    def _lock_reserved(self, order: Order) -> list[OrderLine]:
        """Bloquea las ubicaciones reservadas de golpe y devuelve las líneas en orden de fila de stock."""
        lines = list(order.lines.select_related("reserved_item").exclude(reserved_item=None).order_by("reserved_item_id"))
        self._stock._lock_locations(line.reserved_item.location_id for line in lines)
        return lines

    @staticmethod
    def _locked(order: Order, *expected: str) -> Order:
        locked = (
            Order.objects.select_for_update(of=("self",)).select_related("warehouse", "organization").get(pk=order.pk)
        )
        if locked.status not in expected:
            raise DomainError(f"El pedido está en estado {status_label(locked.status)}, no {' o '.join(map(status_label, expected))}")
        return locked

    @staticmethod
    def _finish(order: Order, status: str, action: str, actor, fields=()) -> Order:
        order.status = status
        order.save(update_fields=["status", *fields])
        # La auditoría bloquea AuditHead, así que va la última, después de los bloqueos de stock.
        audit(action, order, actor, order.organization, warehouse_id=order.warehouse_id)
        return order
