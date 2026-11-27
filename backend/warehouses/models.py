from uuid import uuid4

from django.conf import settings
from django.db import models
from django.db.models import Q


class Warehouse(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT, related_name="+")
    code = models.CharField(max_length=20)
    name = models.CharField(max_length=120)
    city = models.CharField(max_length=80, blank=True)
    color_index = models.PositiveSmallIntegerField(default=0)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["organization", "code"], name="warehouse_code_unique_per_org",
                violation_error_message="A warehouse with this code already exists in the organization."),
        ]

    def __str__(self) -> str:
        return self.code


class ZoneType(models.TextChoices):
    RECEPTION = "RECEPTION"
    QUALITY_CONTROL = "QUALITY_CONTROL"
    STORAGE = "STORAGE"
    COLD = "COLD"
    PICKING = "PICKING"
    DISPATCH = "DISPATCH"


class Zone(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    warehouse = models.ForeignKey(Warehouse, on_delete=models.CASCADE, related_name="zones")
    zone_type = models.CharField(max_length=20, choices=ZoneType)
    name = models.CharField(max_length=60)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["warehouse", "name"], name="zone_name_unique_per_warehouse",
                violation_error_message="This warehouse already has a zone with this name."),
        ]

    def __str__(self) -> str:
        return f"{self.warehouse.code}/{self.name}"


class LocationStatus(models.TextChoices):
    AVAILABLE = "AVAILABLE"
    BLOCKED = "BLOCKED"


class Location(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    zone = models.ForeignKey(Zone, on_delete=models.CASCADE, related_name="locations")
    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT, related_name="+")
    # Único dentro del cliente. Las etiquetas llevan el prefijo del almacén, así que no
    # hace falta repetir el almacén en esta tabla.
    code = models.CharField(max_length=30)
    aisle = models.CharField(max_length=10, blank=True)
    module = models.CharField(max_length=10, blank=True)
    level = models.CharField(max_length=10, blank=True)
    max_weight_kg = models.DecimalField(max_digits=9, decimal_places=2)
    volume_m3 = models.DecimalField(max_digits=7, decimal_places=3)
    status = models.CharField(max_length=10, choices=LocationStatus, default=LocationStatus.AVAILABLE)
    block_reason = models.TextField(blank=True)
    blocked_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["organization", "code"], name="location_code_unique_per_org",
                violation_error_message="A location with this code already exists in the organization."),
            # Regla de negocio del UC-12: un bloqueo siempre tiene un motivo.
            models.CheckConstraint(
                condition=Q(status="AVAILABLE") | ~Q(block_reason=""),
                name="location_block_needs_reason",
                violation_error_message="A blocked location needs a reason.",
            ),
            models.CheckConstraint(condition=Q(max_weight_kg__gt=0), name="location_weight_positive",
                violation_error_message="The maximum weight must be greater than zero."),
            models.CheckConstraint(condition=Q(volume_m3__gt=0), name="location_volume_positive",
                violation_error_message="The volume must be greater than zero."),
        ]

    def __str__(self) -> str:
        return self.code

    def save(self, *args, **kwargs):
        # La ubicación es de la organización de su almacén; así nadie tiene que repetirla.
        if self.organization_id is None:
            self.organization_id = self.zone.warehouse.organization_id
        super().save(*args, **kwargs)

    @property
    def warehouse(self) -> Warehouse:
        return self.zone.warehouse

    @property
    def is_blocked(self) -> bool:
        return self.status == LocationStatus.BLOCKED

    def block(self, reason: str, actor) -> None:
        if not reason.strip():
            raise ValueError("A block needs a reason")
        self.status = LocationStatus.BLOCKED
        self.block_reason = reason.strip()
        self.blocked_by = actor
        self.save(update_fields=["status", "block_reason", "blocked_by"])

    def unblock(self) -> None:
        self.status = LocationStatus.AVAILABLE
        self.block_reason = ""
        self.blocked_by = None
        self.save(update_fields=["status", "block_reason", "blocked_by"])
