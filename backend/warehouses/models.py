from uuid import uuid4

from django.conf import settings
from django.db import models
from django.db.models import Q

# Tope del motivo de un bloqueo. Lo usan la API (BlockSerializer) y Location.block, para que
# tampoco se salte quien llame al modelo directamente.
BLOCK_REASON_MAX_LENGTH = 500


class Warehouse(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT, related_name="+")
    code = models.CharField(max_length=20)
    name = models.CharField(max_length=120)
    city = models.CharField(max_length=80, blank=True)
    color_index = models.PositiveSmallIntegerField(default=0)
    is_active = models.BooleanField(default=True)
    # Plano del almacén tal como lo dibuja el cliente: el servidor no mira su forma interna.
    layout = models.JSONField(default=dict, blank=True)
    occupancy_warning_pct = models.PositiveSmallIntegerField(default=85)
    expiry_warning_days = models.PositiveSmallIntegerField(default=30)
    expiry_critical_days = models.PositiveSmallIntegerField(default=7)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["organization", "code"], name="warehouse_code_unique_per_org",
                violation_error_message="Ya existe un almacén con este código en la organización."),
            models.CheckConstraint(
                condition=Q(occupancy_warning_pct__gte=0, occupancy_warning_pct__lte=100),
                name="warehouse_occupancy_pct_range",
                violation_error_message="El aviso de ocupación debe estar entre 0 y 100.",
            ),
            models.CheckConstraint(
                condition=Q(expiry_critical_days__lte=models.F("expiry_warning_days")),
                name="warehouse_expiry_critical_within_warning",
                violation_error_message="Los días críticos de caducidad no pueden superar los de aviso.",
            ),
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
                violation_error_message="Este almacén ya tiene una zona con este nombre."),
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
    # Copia del almacén de la zona: un UNIQUE no puede cruzar la relación y el código es único por almacén.
    warehouse = models.ForeignKey(Warehouse, on_delete=models.CASCADE, related_name="+")
    # Único dentro del almacén, no de la organización: si no, quien crea una ubicación sabría si el código
    # existe en un almacén que no ve.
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
            models.UniqueConstraint(fields=["warehouse", "code"], name="location_code_unique_per_warehouse",
                violation_error_message="Ya existe una ubicación con este código en el almacén."),
            # Regla de negocio del UC-12: un bloqueo siempre tiene un motivo.
            models.CheckConstraint(
                condition=Q(status="AVAILABLE") | ~Q(block_reason=""),
                name="location_block_needs_reason",
                violation_error_message="Una ubicación bloqueada necesita un motivo.",
            ),
            models.CheckConstraint(condition=Q(max_weight_kg__gt=0), name="location_weight_positive",
                violation_error_message="El peso máximo debe ser mayor que cero."),
            models.CheckConstraint(condition=Q(volume_m3__gt=0), name="location_volume_positive",
                violation_error_message="El volumen debe ser mayor que cero."),
        ]

    def __str__(self) -> str:
        return self.code

    def _copy_from_zone(self) -> None:
        # Almacén y organización salen de la zona; así nadie tiene que repetirlos y no se desalinean.
        self.warehouse_id = self.zone.warehouse_id
        if self.organization_id is None:
            self.organization_id = self.zone.warehouse.organization_id

    def save(self, *args, **kwargs):
        self._copy_from_zone()
        update_fields = kwargs.get("update_fields")
        if update_fields is not None and "zone" in update_fields:
            kwargs["update_fields"] = {*update_fields, "warehouse"}
        super().save(*args, **kwargs)

    def validate_constraints(self, exclude=None):
        # El serializer prueba los UNIQUE antes de guardar: el almacén tiene que ser ya el de la zona nueva.
        self._copy_from_zone()
        super().validate_constraints(exclude=exclude)

    @property
    def is_blocked(self) -> bool:
        return self.status == LocationStatus.BLOCKED

    def block(self, reason: str, actor) -> None:
        reason = reason.strip()
        if not reason:
            raise ValueError("Un bloqueo necesita un motivo")
        if len(reason) > BLOCK_REASON_MAX_LENGTH:
            raise ValueError(f"El motivo del bloqueo no puede pasar de {BLOCK_REASON_MAX_LENGTH} caracteres")
        self.status = LocationStatus.BLOCKED
        self.block_reason = reason
        self.blocked_by = actor
        self.save(update_fields=["status", "block_reason", "blocked_by"])

    def unblock(self) -> None:
        self.status = LocationStatus.AVAILABLE
        self.block_reason = ""
        self.blocked_by = None
        self.save(update_fields=["status", "block_reason", "blocked_by"])


class DockDirection(models.TextChoices):
    INBOUND = "INBOUND"
    OUTBOUND = "OUTBOUND"


class Dock(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    warehouse = models.ForeignKey(Warehouse, on_delete=models.CASCADE, related_name="docks")
    code = models.CharField(max_length=20)
    direction = models.CharField(max_length=10, choices=DockDirection)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["warehouse", "code"], name="dock_code_unique_per_warehouse",
                violation_error_message="Este almacén ya tiene un muelle con este código."),
        ]

    def __str__(self) -> str:
        return f"{self.warehouse.code}/{self.code}"
