from uuid import uuid4

from django.conf import settings
from django.core.validators import MaxLengthValidator
from django.db import models
from django.db.models import Q

from catalog.models import Product, Supplier
from inventory.models import ZERO
from warehouses.models import Dock, Location, Warehouse

# Tope del motivo de una incidencia. Lo usan la API (IncidentSerializer) y ReceptionSvc.report_incident,
# para que tampoco se salte quien llame al servicio directamente.
INCIDENT_REASON_MAX_LENGTH = 500


class ReceptionStatus(models.TextChoices):
    EXPECTED = "EXPECTED"
    RECEIVED = "RECEIVED"
    INCIDENT = "INCIDENT"


class Reception(models.Model):
    """Entrada esperada de un proveedor. Al confirmarla se crea el stock de cada línea."""

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    warehouse = models.ForeignKey(Warehouse, on_delete=models.PROTECT, related_name="receptions")
    code = models.CharField(max_length=40)
    supplier = models.ForeignKey(Supplier, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    dock = models.ForeignKey(Dock, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    expected_at = models.DateTimeField()
    status = models.CharField(max_length=10, choices=ReceptionStatus, default=ReceptionStatus.EXPECTED)
    incident_reason = models.TextField(blank=True, validators=[MaxLengthValidator(INCIDENT_REASON_MAX_LENGTH)])
    asn = models.CharField(max_length=60, blank=True)
    carrier = models.CharField(max_length=80, blank=True)
    # Los rellena ReceptionSvc.confirm.
    received_at = models.DateTimeField(null=True, blank=True)
    received_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["warehouse", "code"], name="reception_code_unique_per_warehouse",
                violation_error_message="Ya existe una recepción con este código en el almacén."),
        ]

    def __str__(self) -> str:
        return self.code


class ReceptionLine(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    reception = models.ForeignKey(Reception, on_delete=models.CASCADE, related_name="lines")
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="+")
    expected_qty = models.DecimalField(max_digits=14, decimal_places=3)
    received_qty = models.DecimalField(max_digits=14, decimal_places=3, default=ZERO)
    lot_code = models.CharField(max_length=40, blank=True)
    expires_at = models.DateField(null=True, blank=True)
    putaway_location = models.ForeignKey(Location, null=True, blank=True, on_delete=models.PROTECT, related_name="+")

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(expected_qty__gt=0), name="receptionline_expected_positive"),
            models.CheckConstraint(condition=Q(received_qty__gte=0), name="receptionline_received_not_negative"),
        ]
