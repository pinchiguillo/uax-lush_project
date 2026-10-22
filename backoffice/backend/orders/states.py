"""Life cycle of an order (State pattern).

Each status is a class that knows which actions are allowed and what each one does.
The ``Order`` row only stores the name of its status. ``OrderService`` picks the
matching state object, runs the action inside a transaction and publishes the event.
States have no data of their own, so one shared instance per status is enough.
"""
from decimal import Decimal

from common.errors import DomainError
from inventory.services import StockSvc

from .models import Order, OrderStatus


class InvalidTransition(DomainError):
    def __init__(self, order: Order, action: str):
        super().__init__(f"Order {order.code} is {order.status}, so it cannot {action}")


class OrderState:
    """Base class. Any action that a state does not override is not allowed in it."""

    status: OrderStatus

    def start_picking(self, order: Order, stock: StockSvc) -> None:
        raise InvalidTransition(order, "start picking")

    def confirm_picking(self, order: Order, picked: dict) -> None:
        raise InvalidTransition(order, "confirm picking")

    def ship(self, order: Order, stock: StockSvc, tracking_reference: str, actor) -> None:
        raise InvalidTransition(order, "ship")

    def cancel(self, order: Order, stock: StockSvc) -> None:
        raise InvalidTransition(order, "cancel")

    def can(self, action: str) -> bool:
        """True when the state overrides the action. The UI uses it to show buttons."""
        return getattr(type(self), action) is not getattr(OrderState, action)


class Pending(OrderState):
    status = OrderStatus.PENDING

    def start_picking(self, order, stock):
        for line in order.lines.select_related("product"):
            line.reserved_item = stock.reserve(
                warehouse=order.warehouse, product=line.product, quantity=line.quantity
            )
            line.save(update_fields=["reserved_item"])
        order.status = OrderStatus.PICKING

    def cancel(self, order, stock):
        order.status = OrderStatus.CANCELLED


class Picking(OrderState):
    status = OrderStatus.PICKING

    def confirm_picking(self, order, picked):
        for line in order.lines.all():
            quantity = Decimal(picked.get(line.pk, line.picked_qty))
            if quantity > line.quantity:
                raise DomainError(f"Cannot pick {quantity} of {line.quantity}")
            line.picked_qty = quantity
            line.packed = line.is_complete()
            line.save(update_fields=["picked_qty", "packed"])
        if order.ready_for_dispatch():
            order.status = OrderStatus.PACKED

    def cancel(self, order, stock):
        _release_reservations(order, stock)
        order.status = OrderStatus.CANCELLED


class Packed(OrderState):
    status = OrderStatus.PACKED

    def ship(self, order, stock, tracking_reference, actor):
        for line in order.lines.select_related("reserved_item"):
            stock.consume_reserved(
                item=line.reserved_item, quantity=line.quantity, actor=actor, reference=order.code
            )
        order.tracking_reference = tracking_reference
        order.status = OrderStatus.SHIPPED

    def cancel(self, order, stock):
        _release_reservations(order, stock)
        order.status = OrderStatus.CANCELLED


class Shipped(OrderState):
    status = OrderStatus.SHIPPED


class Cancelled(OrderState):
    status = OrderStatus.CANCELLED


def _release_reservations(order: Order, stock: StockSvc) -> None:
    for line in order.lines.exclude(reserved_item=None).select_related("reserved_item"):
        stock.release(item=line.reserved_item, quantity=line.quantity)
        line.reserved_item = None
        line.save(update_fields=["reserved_item"])


STATES = {
    state.status: state
    for state in (Pending(), Picking(), Packed(), Shipped(), Cancelled())
}
