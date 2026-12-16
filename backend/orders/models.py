from datetime import datetime
from uuid import uuid4

from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from catalog.models import Product
from inventory.models import ZERO
from warehouses.models import Dock, Location, Warehouse


class OrderStatus(models.TextChoices):
    PENDING = "PENDING"
    PICKING = "PICKING"
    PACKED = "PACKED"
    SHIPPED = "SHIPPED"
    CANCELLED = "CANCELLED"


class Order(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT, related_name="+")
    warehouse = models.ForeignKey(Warehouse, on_delete=models.PROTECT, related_name="orders")
    code = models.CharField(max_length=40)
    status = models.CharField(max_length=10, choices=OrderStatus, default=OrderStatus.PENDING)
    cutoff_at = models.DateTimeField()
    destination_address = models.TextField()
    tracking_reference = models.CharField(max_length=60, blank=True)
    customer = models.CharField(max_length=120, blank=True)
    carrier = models.CharField(max_length=80, blank=True)
    service = models.CharField(max_length=40, blank=True)
    notes = models.TextField(blank=True)
    dock = models.ForeignKey(Dock, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    # Lo rellena OrderService.ship.
    shipped_at = models.DateTimeField(null=True, blank=True)
    # De dónde vino el pedido y el identificador que tenía allí. Vacío en los pedidos manuales.
    channel = models.CharField(max_length=30, blank=True)
    external_id = models.CharField(max_length=80, blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["warehouse", "code"], name="order_code_unique_per_warehouse",
                violation_error_message="Ya existe un pedido con este código en el almacén."),
            # Un pedido de un canal no se crea dos veces. Por almacén y no por organización: si no, quien crea
            # un pedido sabría si el id externo existe en un almacén que no ve.
            models.UniqueConstraint(
                fields=["warehouse", "channel", "external_id"],
                condition=~Q(external_id=""),
                name="order_external_id_unique_per_warehouse_channel",
                violation_error_message="Ya existe un pedido con este id externo en este canal.",
            ),
        ]
        indexes = [models.Index(fields=["warehouse", "status"], name="order_warehouse_status")]

    def __str__(self) -> str:
        return self.code

    def save(self, *args, **kwargs):
        # El pedido es de la organización de su almacén.
        if self.organization_id is None:
            self.organization_id = self.warehouse.organization_id
        super().save(*args, **kwargs)

    def ready_for_dispatch(self) -> bool:
        lines = list(self.lines.all())
        return bool(lines) and all(line.is_complete() for line in lines)

    def is_late(self, now: datetime | None = None) -> bool:
        now = now or timezone.now()
        return self.status in (OrderStatus.PENDING, OrderStatus.PICKING) and now > self.cutoff_at


class OrderLine(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    order = models.ForeignKey(Order, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="+")
    quantity = models.DecimalField(max_digits=14, decimal_places=3)
    weight_kg = models.DecimalField(max_digits=10, decimal_places=3, default=ZERO)
    picked_qty = models.DecimalField(max_digits=14, decimal_places=3, default=ZERO)
    # La fila de stock reservada para esta línea. Identifica la ubicación y el lote, así que
    # la ubicación de origen no se guarda una segunda vez.
    reserved_item = models.ForeignKey(
        "inventory.StockItem", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    packed = models.BooleanField(default=False)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["order", "product"], name="orderline_one_per_product",
                violation_error_message="El pedido ya tiene una línea para este producto."),
            models.CheckConstraint(condition=Q(quantity__gt=0), name="orderline_quantity_positive",
                violation_error_message="La cantidad debe ser mayor que cero."),
            models.CheckConstraint(condition=Q(weight_kg__gte=0), name="orderline_weight_not_negative",
                violation_error_message="El peso no puede ser negativo."),
            models.CheckConstraint(
                condition=Q(picked_qty__gte=0) & Q(picked_qty__lte=F("quantity")),
                name="orderline_picked_within_quantity",
                violation_error_message="La cantidad preparada debe estar entre cero y la cantidad pedida.",
            ),
        ]

    @property
    def source_location(self) -> Location | None:
        return self.reserved_item.location if self.reserved_item_id else None

    def is_complete(self) -> bool:
        return self.picked_qty == self.quantity
