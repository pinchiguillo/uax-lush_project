"""Subscriber that keeps the stock alerts up to date after every movement."""
from common.events import bus
from inventory.events import StockMovementRecorded
from inventory.models import StockItem, StockPolicy
from warehouses.models import Warehouse
from catalog.models import Product

from .models import Alert, AlertType, Severity


def evaluate_stock_alerts(event: StockMovementRecorded) -> None:
    warehouse = Warehouse.objects.get(pk=event.warehouse_id)
    product = Product.objects.get(pk=event.product_id)
    available = StockItem.objects.in_warehouse(warehouse.pk).filter(product=product).available_total()
    policy = StockPolicy.objects.filter(warehouse=warehouse, product=product).first()

    wanted = None
    if available <= 0:
        wanted = (AlertType.OUT_OF_STOCK, Severity.CRITICAL)
    elif policy and policy.is_below_min(available):
        wanted = (AlertType.BELOW_MIN, Severity.WARNING)

    open_alerts = Alert.objects.filter(warehouse=warehouse, target_ref=product.sku, resolved_at__isnull=True)
    for alert in open_alerts:
        if wanted is None or alert.alert_type != wanted[0]:
            alert.resolve()
    if wanted:
        Alert.objects.get_or_create(
            warehouse=warehouse, alert_type=wanted[0], target_ref=product.sku,
            resolved_at=None, defaults={"severity": wanted[1]},
        )


bus.subscribe(StockMovementRecorded, evaluate_stock_alerts)
