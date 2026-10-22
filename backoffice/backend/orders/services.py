from django.db import transaction

from common.events import EventBus, bus as default_bus
from inventory.services import StockSvc

from .events import OrderStatusChanged
from .models import Order


class OrderService:
    """Runs the actions of an order. The rules themselves live in ``states.py``."""

    def __init__(self, stock: StockSvc | None = None, bus: EventBus = default_bus) -> None:
        self._bus = bus
        self._stock = stock or StockSvc(bus)

    def start_picking(self, order_id, actor) -> Order:
        return self._run(order_id, actor, lambda order: order.state.start_picking(order, self._stock))

    def confirm_picking(self, order_id, picked: dict, actor) -> Order:
        return self._run(order_id, actor, lambda order: order.state.confirm_picking(order, picked))

    def ship(self, order_id, tracking_reference: str, actor) -> Order:
        return self._run(
            order_id, actor, lambda order: order.state.ship(order, self._stock, tracking_reference, actor)
        )

    def cancel(self, order_id, actor) -> Order:
        return self._run(order_id, actor, lambda order: order.state.cancel(order, self._stock))

    @transaction.atomic
    def _run(self, order_id, actor, action) -> Order:
        order = (
            Order.objects.select_for_update(of=("self",))
            .select_related("warehouse")
            .get(pk=order_id)
        )
        old_status = order.status
        action(order)
        order.save(update_fields=["status", "tracking_reference"])
        if order.status != old_status:
            event = OrderStatusChanged(
                order.pk, order.warehouse_id, old_status, order.status, actor.pk
            )
            self._bus.publish(event)
        return order
