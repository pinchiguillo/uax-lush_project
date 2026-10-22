import uuid
from datetime import datetime

from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from catalog.models import Product
from inventory.models import ZERO
from warehouses.models import Location, Warehouse


class OrderStatus(models.TextChoices):
    PENDING = "PENDING"
    PICKING = "PICKING"
    PACKED = "PACKED"
    SHIPPED = "SHIPPED"
    CANCELLED = "CANCELLED"


class Order(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    warehouse = models.ForeignKey(Warehouse, on_delete=models.PROTECT, related_name="orders")
    code = models.CharField(max_length=40)
    status = models.CharField(max_length=10, choices=OrderStatus, default=OrderStatus.PENDING)
    cutoff_at = models.DateTimeField()
    destination_address = models.TextField()
    tracking_reference = models.CharField(max_length=60, blank=True)
    # Where the order came from and the identifier it had there. Empty for manual orders.
    channel = models.CharField(max_length=30, blank=True)
    external_id = models.CharField(max_length=80, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["warehouse", "code"], name="order_code_unique_per_warehouse"),
            # A webhook delivered twice cannot create two orders.
            models.UniqueConstraint(
                fields=["channel", "external_id"],
                condition=~Q(external_id=""),
                name="order_external_id_unique_per_channel",
            ),
        ]
        indexes = [models.Index(fields=["warehouse", "status"], name="order_warehouse_status")]

    def __str__(self) -> str:
        return self.code

    @property
    def state(self):
        """The object that holds the rules of the current status."""
        from .states import STATES

        return STATES[self.status]

    def ready_for_dispatch(self) -> bool:
        lines = list(self.lines.all())
        return bool(lines) and all(line.is_complete() for line in lines)

    def is_late(self, now: datetime | None = None) -> bool:
        now = now or timezone.now()
        return self.status in (OrderStatus.PENDING, OrderStatus.PICKING) and now > self.cutoff_at


class OrderLine(models.Model):
    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="+")
    quantity = models.DecimalField(max_digits=14, decimal_places=3)
    weight_kg = models.DecimalField(max_digits=10, decimal_places=3, default=ZERO)
    picked_qty = models.DecimalField(max_digits=14, decimal_places=3, default=ZERO)
    # The stock row reserved for this line. It identifies the location and the lot, so
    # the source location is not stored a second time.
    reserved_item = models.ForeignKey(
        "inventory.StockItem", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    packed = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["order", "product"], name="orderline_one_per_product"),
            models.CheckConstraint(condition=Q(quantity__gt=0), name="orderline_quantity_positive"),
            models.CheckConstraint(condition=Q(weight_kg__gte=0), name="orderline_weight_not_negative"),
            models.CheckConstraint(
                condition=Q(picked_qty__gte=0) & Q(picked_qty__lte=F("quantity")),
                name="orderline_picked_within_quantity",
            ),
        ]

    @property
    def source_location(self) -> Location | None:
        return self.reserved_item.location if self.reserved_item_id else None

    def is_complete(self) -> bool:
        return self.picked_qty == self.quantity
