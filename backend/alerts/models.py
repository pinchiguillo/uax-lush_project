from uuid import uuid4

from django.db import models
from django.db.models import Q
from django.utils import timezone

from warehouses.models import Warehouse


class AlertType(models.TextChoices):
    OUT_OF_STOCK = "OUT_OF_STOCK"
    BELOW_MIN = "BELOW_MIN"


class Severity(models.TextChoices):
    WARNING = "WARNING"
    CRITICAL = "CRITICAL"


class Alert(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    warehouse = models.ForeignKey(Warehouse, null=True, blank=True, on_delete=models.CASCADE, related_name="alerts")
    alert_type = models.CharField(max_length=30, choices=AlertType)
    severity = models.CharField(max_length=10, choices=Severity)
    target_ref = models.CharField(max_length=120)
    created_at = models.DateTimeField(default=timezone.now)
    resolved_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            # Only one open alert of each type for each target.
            models.UniqueConstraint(
                fields=["warehouse", "alert_type", "target_ref"],
                condition=Q(resolved_at__isnull=True),
                name="alert_one_open_per_target",
            ),
        ]

    def resolve(self) -> None:
        self.resolved_at = timezone.now()
        self.save(update_fields=["resolved_at"])
