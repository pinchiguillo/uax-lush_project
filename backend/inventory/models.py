from decimal import Decimal
from uuid import uuid4

from django.conf import settings
from django.db import models
from django.db.models import F, Q, Sum
from django.utils import timezone

from catalog.models import Lot, Product
from common.append_only import AppendOnlyModel
from common.errors import DomainError
from warehouses.models import Location, Warehouse, Zone

ZERO = Decimal("0")


class StockStatus(models.TextChoices):
    AVAILABLE = "AVAILABLE"
    QC_HOLD = "QC_HOLD"
    BLOCKED = "BLOCKED"


class StockItemQuerySet(models.QuerySet):
    def sellable(self):
        """Stock que se puede prometer a un pedido."""
        # Un lote caducado no se vende; el que caduca hoy todavía sí.
        return self.filter(status=StockStatus.AVAILABLE, location__status="AVAILABLE").exclude(
            lot__expires_at__lt=timezone.localdate()
        )

    def in_warehouse(self, warehouse_id):
        return self.filter(location__zone__warehouse_id=warehouse_id)

    def available_total(self) -> Decimal:
        total = self.sellable().aggregate(total=Sum(F("on_hand") - F("reserved")))["total"]
        return total or ZERO


class StockItem(models.Model):
    """Cantidad de un producto, y opcionalmente de un lote, en una ubicación."""

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    location = models.ForeignKey(Location, on_delete=models.PROTECT, related_name="stock_items")
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="stock_items")
    lot = models.ForeignKey(Lot, null=True, blank=True, on_delete=models.PROTECT, related_name="stock_items")
    on_hand = models.DecimalField(max_digits=14, decimal_places=3, default=ZERO)
    reserved = models.DecimalField(max_digits=14, decimal_places=3, default=ZERO)
    status = models.CharField(max_length=10, choices=StockStatus, default=StockStatus.AVAILABLE)

    objects = StockItemQuerySet.as_manager()

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(on_hand__gte=0), name="stockitem_on_hand_not_negative"),
            models.CheckConstraint(condition=Q(reserved__gte=0), name="stockitem_reserved_not_negative"),
            models.CheckConstraint(condition=Q(reserved__lte=F("on_hand")), name="stockitem_reserved_within_on_hand"),
            # Un lote NULL nunca es igual a otro NULL, así que cada caso necesita su propio índice.
            models.UniqueConstraint(
                fields=["location", "product", "lot"],
                condition=Q(lot__isnull=False),
                name="stockitem_unique_with_lot",
            ),
            models.UniqueConstraint(
                fields=["location", "product"],
                condition=Q(lot__isnull=True),
                name="stockitem_unique_without_lot",
            ),
        ]
        indexes = [models.Index(fields=["product", "location"], name="stockitem_product_location")]

    @property
    def available(self) -> Decimal:
        if self.status != StockStatus.AVAILABLE or self.location.is_blocked:
            return ZERO
        # Igual que sellable(): así la API, el reserve del modelo y las salidas dicen lo mismo.
        if self.lot_id and self.lot.expires_at and self.lot.expires_at < timezone.localdate():
            return ZERO
        return self.on_hand - self.reserved

    # Estos métodos cambian el objeto en memoria. StockSvc lo guarda dentro de una transacción.
    def increase(self, quantity: Decimal) -> None:
        self._check_positive(quantity)
        self.on_hand += quantity

    def decrease(self, quantity: Decimal) -> None:
        self._check_positive(quantity)
        if quantity > self.on_hand - self.reserved:
            raise DomainError("No se puede retirar más que la cantidad sin reservar")
        self.on_hand -= quantity

    def reserve(self, quantity: Decimal) -> None:
        self._check_positive(quantity)
        if quantity > self.available:
            raise DomainError("No se puede reservar más que la cantidad disponible")
        self.reserved += quantity

    def release(self, quantity: Decimal) -> None:
        self._check_positive(quantity)
        if quantity > self.reserved:
            raise DomainError("No se puede liberar más que la cantidad reservada")
        self.reserved -= quantity

    @staticmethod
    def _check_positive(quantity: Decimal) -> None:
        # Una cantidad negativa convertiría un aumento en una disminución y se saltaría las comprobaciones.
        if quantity <= 0:
            raise DomainError("La cantidad debe ser mayor que cero")


class StockPolicy(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    product = models.ForeignKey(Product, on_delete=models.CASCADE, related_name="policies")
    warehouse = models.ForeignKey(Warehouse, on_delete=models.CASCADE, related_name="policies")
    min_qty = models.DecimalField(max_digits=14, decimal_places=3)
    max_qty = models.DecimalField(max_digits=14, decimal_places=3)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["product", "warehouse"], name="stockpolicy_unique_pair",
                violation_error_message="Este producto ya tiene una política de stock en este almacén."),
            models.CheckConstraint(condition=Q(min_qty__gte=0), name="stockpolicy_min_not_negative",
                violation_error_message="La cantidad mínima no puede ser negativa."),
            models.CheckConstraint(condition=Q(max_qty__gte=F("min_qty")), name="stockpolicy_max_not_below_min",
                violation_error_message="La cantidad máxima no puede ser inferior a la mínima."),
        ]

    def is_below_min(self, quantity: Decimal) -> bool:
        return quantity < self.min_qty


class MovementType(models.TextChoices):
    ENTRY = "ENTRY"
    EXIT = "EXIT"
    RELOCATION = "RELOCATION"
    ADJUSTMENT = "ADJUSTMENT"
    TRANSFER_OUT = "TRANSFER_OUT"
    TRANSFER_IN = "TRANSFER_IN"
    COUNT_CORRECTION = "COUNT_CORRECTION"


_ONLY_TO = Q(from_location__isnull=True, to_location__isnull=False)
_ONLY_FROM = Q(from_location__isnull=False, to_location__isnull=True)
_FROM_AND_TO = Q(from_location__isnull=False, to_location__isnull=False) & ~Q(from_location=F("to_location"))


class StockMovement(AppendOnlyModel):
    """Un cambio de cantidad. Las filas nunca se actualizan ni se borran."""

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    # Repetido a propósito: la exportación de auditoría filtra los movimientos por almacén y fecha,
    # y una fila del historial no debe cambiar si la estructura cambia más adelante.
    warehouse = models.ForeignKey(Warehouse, on_delete=models.PROTECT, related_name="movements")
    movement_type = models.CharField(max_length=20, choices=MovementType)
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="movements")
    lot = models.ForeignKey(Lot, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    from_location = models.ForeignKey(
        Location, null=True, blank=True, on_delete=models.PROTECT, related_name="movements_out"
    )
    to_location = models.ForeignKey(
        Location, null=True, blank=True, on_delete=models.PROTECT, related_name="movements_in"
    )
    quantity = models.DecimalField(max_digits=14, decimal_places=3)
    actor = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    occurred_at = models.DateTimeField(default=timezone.now)
    reference = models.CharField(max_length=60, blank=True)
    justification = models.TextField(blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gt=0), name="movement_quantity_positive"),
            # La cantidad siempre es positiva, así que el sentido sale de las ubicaciones. Cada uno de
            # los siete tipos tiene una única forma permitida, y un tipo que no aparece no tiene ninguna.
            models.CheckConstraint(
                condition=(
                    Q(movement_type__in=[MovementType.ENTRY, MovementType.TRANSFER_IN]) & _ONLY_TO
                    | Q(movement_type__in=[MovementType.EXIT, MovementType.TRANSFER_OUT]) & _ONLY_FROM
                    | Q(movement_type=MovementType.RELOCATION) & _FROM_AND_TO
                    | Q(movement_type__in=[MovementType.ADJUSTMENT, MovementType.COUNT_CORRECTION])
                    & (_ONLY_FROM | _ONLY_TO)
                ),
                name="movement_locations_match_type",
            ),
        ]
        indexes = [
            models.Index(fields=["warehouse", "occurred_at"], name="movement_warehouse_time"),
            models.Index(fields=["product", "occurred_at"], name="movement_product_time"),
        ]


class AdjustmentReason(models.TextChoices):
    COUNT_ERROR = "COUNT_ERROR"
    DAMAGE = "DAMAGE"
    LOSS = "LOSS"
    EXPIRED = "EXPIRED"
    OTHER = "OTHER"


class AdjustmentStatus(models.TextChoices):
    PROPOSED = "PROPOSED"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"


class StockAdjustment(models.Model):
    """Corrección de stock propuesta por un operario. Solo al aprobarla se registra el movimiento."""

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    stock_item = models.ForeignKey(StockItem, on_delete=models.PROTECT, related_name="adjustments")
    delta = models.DecimalField(max_digits=14, decimal_places=3)
    reason = models.CharField(max_length=20, choices=AdjustmentReason)
    justification = models.TextField()
    proposed_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    status = models.CharField(max_length=10, choices=AdjustmentStatus, default=AdjustmentStatus.PROPOSED)
    rejection_reason = models.TextField(blank=True)
    movement = models.ForeignKey(StockMovement, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    decided_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=~Q(delta=0), name="adjustment_delta_not_zero",
                violation_error_message="El ajuste no puede ser cero."),
            models.CheckConstraint(condition=~Q(justification=""), name="adjustment_justification_not_blank",
                violation_error_message="El ajuste necesita una justificación."),
        ]


class LotAssignment(models.Model):
    """Retención de un lote: reserva lo disponible de una fila de stock hasta que se libera."""

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    stock_item = models.ForeignKey(StockItem, on_delete=models.PROTECT, related_name="assignments")
    quantity = models.DecimalField(max_digits=14, decimal_places=3)
    assigned_by = models.ForeignKey(settings.AUTH_USER_MODEL, on_delete=models.PROTECT, related_name="+")
    created_at = models.DateTimeField(default=timezone.now)
    released_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(quantity__gt=0), name="lotassignment_quantity_positive",
                violation_error_message="La cantidad debe ser mayor que cero."),
            models.UniqueConstraint(
                fields=["stock_item"], condition=Q(released_at__isnull=True), name="lotassignment_one_open_per_item",
                violation_error_message="La fila de existencias ya tiene una retención abierta.",
            ),
        ]


class CountStatus(models.TextChoices):
    OPEN = "OPEN"
    PENDING_APPROVAL = "PENDING_APPROVAL"
    APPROVED = "APPROVED"
    REJECTED = "REJECTED"


class CycleCount(models.Model):
    """Recuento de una zona o de un pasillo. Sus líneas son la foto del stock al empezar."""

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    warehouse = models.ForeignKey(Warehouse, on_delete=models.PROTECT, related_name="cycle_counts")
    code = models.CharField(max_length=40)
    # El alcance es una zona o un pasillo del almacén, nunca los dos.
    zone = models.ForeignKey(Zone, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    aisle = models.CharField(max_length=10, blank=True)
    counted_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    approved_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    status = models.CharField(max_length=20, choices=CountStatus, default=CountStatus.OPEN)
    rejection_reason = models.TextField(blank=True)
    created_at = models.DateTimeField(default=timezone.now)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["warehouse", "code"], name="cyclecount_code_unique_per_warehouse",
                violation_error_message="Ya existe un recuento con este código en el almacén."),
            models.CheckConstraint(
                condition=(Q(zone__isnull=False) & Q(aisle="")) | (Q(zone__isnull=True) & ~Q(aisle="")),
                name="cyclecount_zone_xor_aisle",
                violation_error_message="Indica exactamente una de zona o pasillo.",
            ),
        ]

    def __str__(self) -> str:
        return self.code


class CountLine(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    count = models.ForeignKey(CycleCount, on_delete=models.CASCADE, related_name="lines")
    location = models.ForeignKey(Location, on_delete=models.PROTECT, related_name="+")
    product = models.ForeignKey(Product, on_delete=models.PROTECT, related_name="+")
    lot = models.ForeignKey(Lot, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    expected_qty = models.DecimalField(max_digits=14, decimal_places=3)
    counted_qty = models.DecimalField(max_digits=14, decimal_places=3, null=True, blank=True)

    class Meta:
        constraints = [
            models.CheckConstraint(condition=Q(counted_qty__isnull=True) | Q(counted_qty__gte=0),
                name="countline_counted_not_negative",
                violation_error_message="La cantidad contada no puede ser negativa."),
        ]
