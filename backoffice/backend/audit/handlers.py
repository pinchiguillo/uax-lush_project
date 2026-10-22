"""Subscribers that copy every business event into the audit log."""
from common.events import bus
from inventory.events import StockMovementRecorded
from inventory.models import StockMovement
from orders.events import OrderStatusChanged

from .models import AuditLog


def log_movement(event: StockMovementRecorded) -> None:
    actor_id = StockMovement.objects.values_list("actor_id", flat=True).get(pk=event.movement_id)
    AuditLog.append(
        action=f"stock.{event.movement_type.lower()}",
        target_ref=f"movement:{event.movement_id}",
        actor_id=actor_id,
        warehouse_id=event.warehouse_id,
    )


def log_order_status(event: OrderStatusChanged) -> None:
    AuditLog.append(
        action="order.status",
        target_ref=f"order:{event.order_id}:{event.old_status}>{event.new_status}",
        actor_id=event.actor_id,
        warehouse_id=event.warehouse_id,
    )


bus.subscribe(StockMovementRecorded, log_movement)
bus.subscribe(OrderStatusChanged, log_order_status)
