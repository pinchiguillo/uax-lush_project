"""Subscribers of the integrations module. They only write outbox rows."""
from common.events import bus
from inventory.events import StockMovementRecorded
from inventory.models import StockItem
from warehouses.models import Warehouse
from catalog.models import Product

from .models import OutboxEvent


def enqueue_stock_level(event: StockMovementRecorded) -> None:
    """Queues the new absolute level of the product, not the difference.

    Sending the same message twice leaves the channel in the same state, so a retry
    after a timeout is harmless.
    """
    sku = Product.objects.values_list("sku", flat=True).get(pk=event.product_id)
    warehouse = Warehouse.objects.get(pk=event.warehouse_id)
    stock = StockItem.objects.in_warehouse(event.warehouse_id)
    available = stock.filter(product_id=event.product_id).available_total()
    payload = {"sku": sku, "warehouse_code": warehouse.code, "available": f"{available:.3f}"}
    OutboxEvent.objects.create(topic="stock.changed", payload=payload)


bus.subscribe(StockMovementRecorded, enqueue_stock_level)
