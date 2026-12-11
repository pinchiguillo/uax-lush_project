from uuid import uuid4

from django.conf import settings
from django.db import models
from django.db.models import F, Q
from django.utils import timezone

from catalog.models import Product
from warehouses.models import Dock, Location, Warehouse


class TransferStatus(models.TextChoices):
    DRAFT = "DRAFT"
    CONFIRMED = "CONFIRMED"
    IN_TRANSIT = "IN_TRANSIT"
    RECEIVED = "RECEIVED"
    CANCELLED = "CANCELLED"


class Transfer(models.Model):
    """Traspaso entre dos almacenes de la misma organización."""

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT, related_name="+")
    code = models.CharField(max_length=40)
    source_warehouse = models.ForeignKey(Warehouse, on_delete=models.PROTECT, related_name="transfers_out")
    target_warehouse = models.ForeignKey(Warehouse, on_delete=models.PROTECT, related_name="transfers_in")
    status = models.CharField(max_length=10, choices=TransferStatus, default=TransferStatus.DRAFT)
    pickup_at = models.DateTimeField(null=True, blank=True)
    expected_arrival_at = models.DateTimeField(null=True, blank=True)
    inbound_dock = models.ForeignKey(Dock, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    carrier = models.CharField(max_length=80, blank=True)
    vehicle_type = models.CharField(max_length=40, blank=True)
    instructions = models.TextField(blank=True)
    # Lo rellena perform_create.
    created_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            # Por almacén de origen, que es donde hace falta rol para crearlo: un UNIQUE de la organización
            # revelaría códigos de traspasos entre almacenes que no se ven.
            models.UniqueConstraint(fields=["source_warehouse", "code"], name="transfer_code_unique_per_source",
                violation_error_message="Ya existe un traspaso con este código en el almacén de origen."),
            models.CheckConstraint(
                condition=~Q(source_warehouse=F("target_warehouse")), name="transfer_warehouses_differ",
                violation_error_message="El almacén de origen y el de destino deben ser distintos.",
            ),
        ]

    def __str__(self) -> str:
        return self.code


class TransferLine(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    transfer = models.ForeignKey(Transfer, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="+")
    quantity = models.DecimalField(max_digits=14, decimal_places=3)
    # Ubicación del almacén de destino donde se coloca lo recibido.
    target_location = models.ForeignKey(Location, on_delete=models.PROTECT, related_name="+")
    # La fila de stock reservada en origen al confirmar.
    reserved_item = models.ForeignKey(
        "inventory.StockItem", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gt=0), name="transferline_quantity_positive"),
        ]
