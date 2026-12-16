from uuid import uuid4

from django.db import models
from django.utils import timezone


class Report(models.TextChoices):
    INVENTORY = "INVENTORY"
    MOVEMENTS = "MOVEMENTS"
    LOTS = "LOTS"
    ORDERS = "ORDERS"
    COUNTS = "COUNTS"


class Frequency(models.TextChoices):
    DAILY = "DAILY"
    WEEKLY = "WEEKLY"
    MONTHLY = "MONTHLY"


class ScheduledExport(models.Model):
    """Exportación programada. Solo se guarda el aviso: ni hay planificador ni se generan ficheros
    (los CSV se exportan en el cliente)."""

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.CASCADE, related_name="+")
    name = models.CharField(max_length=120)
    report = models.CharField(max_length=20, choices=Report)
    frequency = models.CharField(max_length=10, choices=Frequency)
    enabled = models.BooleanField(default=True)
    created_at = models.DateTimeField(default=timezone.now)
