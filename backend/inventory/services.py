"""Servicios de aplicación del módulo de inventario. Todo cambio de stock pasa por aquí."""
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import F

from catalog.models import Lot, Product
from common.errors import DomainError
from common.events import EventBus, bus as default_bus
from warehouses.models import Location, Warehouse

from .events import StockMovementRecorded
from .models import MovementType, StockItem, StockMovement


class InsufficientStock(DomainError):
    def __init__(self, sku: str, requested: Decimal, available: Decimal):
        super().__init__(f"{sku}: requested {requested}, available {available}")


class LocationBlocked(DomainError):
    pass


class StockSvc:
    def __init__(self, bus: EventBus = default_bus) -> None:
        self._bus = bus

    # --------------------------------------------------------------- entradas
    @transaction.atomic
    def register_entry(
        self, *, warehouse: Warehouse, sku: str, quantity: Decimal, location: Location, actor,
        lot_code: str = "", expires_at=None, reference: str = "",
    ) -> StockMovement:
        self._check_positive(quantity)
        self._check_location(location, warehouse)
        product = Product.objects.get(sku=sku)
        lot = None
        if lot_code:
            lot, _ = Lot.objects.get_or_create(
                product=product, lot_code=lot_code, defaults={"expires_at": expires_at}
            )
        item = self._locked_item(location, product, lot)
        item.increase(quantity)
        item.save(update_fields=["on_hand"])
        return self._record(
            MovementType.ENTRY, warehouse, product, lot, quantity, actor,
            to_location=location, reference=reference,
        )

    # ---------------------------------------------------------------- salidas
    @transaction.atomic
    def register_exit(
        self, *, warehouse: Warehouse, sku: str, quantity: Decimal, actor, reference: str = ""
    ) -> list[StockMovement]:
        """Saca la cantidad de tantas ubicaciones como haga falta, empezando por la caducidad más próxima."""
        self._check_positive(quantity)
        product = Product.objects.get(sku=sku)
        # Primero se decide de dónde sale todo. Solo si se cubre la cantidad entera
        # se escribe algo, así que una salida rechazada no deja rastro.
        plan, remaining = [], quantity
        for item in self._sellable_items(warehouse, product):
            taken = min(item.available, remaining)
            if taken > 0:
                plan.append((item, taken))
                remaining -= taken
        if remaining > 0:
            raise InsufficientStock(sku, quantity, quantity - remaining)
        movements = []
        for item, taken in plan:
            item.decrease(taken)
            item.save(update_fields=["on_hand"])
            movements.append(
                self._record(
                    MovementType.EXIT, warehouse, product, item.lot, taken, actor,
                    from_location=item.location, reference=reference,
                )
            )
        return movements

    # ------------------------------------------------------------- reubicación
    @transaction.atomic
    def relocate(self, *, stock_item_id, to_location: Location, quantity: Decimal, actor) -> StockMovement:
        self._check_positive(quantity)
        source = StockItem.objects.select_related("location__zone__warehouse").get(pk=stock_item_id)
        warehouse = source.location.zone.warehouse
        if source.location_id == to_location.pk:
            raise DomainError("The source and the destination are the same location")
        self._check_location(to_location, warehouse)
        destination = self._get_or_create_item(to_location, source.product, source.lot)
        # Las dos filas se bloquean en orden de clave primaria, así que dos reubicaciones no se interbloquean.
        rows = {
            row.pk: row
            for row in StockItem.objects.select_for_update(of=("self",))
            .select_related("location").filter(pk__in=[source.pk, destination.pk]).order_by("pk")
        }
        source, destination = rows[source.pk], rows[destination.pk]
        if quantity > source.available:
            raise InsufficientStock(source.product.sku, quantity, source.available)
        source.decrease(quantity)
        destination.increase(quantity)
        source.save(update_fields=["on_hand"])
        destination.save(update_fields=["on_hand"])
        return self._record(
            MovementType.RELOCATION, warehouse, source.product, source.lot, quantity, actor,
            from_location=source.location, to_location=to_location,
        )

    # ---------------------------------------------------------------- reservas
    @transaction.atomic
    def reserve(self, *, warehouse: Warehouse, product: Product, quantity: Decimal) -> StockItem:
        """Reserva la cantidad en una sola ubicación, empezando por la caducidad más próxima."""
        self._check_positive(quantity)
        for item in self._sellable_items(warehouse, product):
            if item.available >= quantity:
                item.reserve(quantity)
                item.save(update_fields=["reserved"])
                return item
        total = StockItem.objects.in_warehouse(warehouse.pk).filter(product=product).available_total()
        raise InsufficientStock(product.sku, quantity, total)

    @transaction.atomic
    def release(self, *, item: StockItem, quantity: Decimal) -> None:
        locked = StockItem.objects.select_for_update().get(pk=item.pk)
        locked.release(quantity)
        locked.save(update_fields=["reserved"])

    @transaction.atomic
    def consume_reserved(self, *, item: StockItem, quantity: Decimal, actor, reference: str = "") -> StockMovement:
        """Convierte una reserva en una salida."""
        locked = StockItem.objects.select_for_update().select_related("location__zone").get(pk=item.pk)
        locked.release(quantity)
        locked.decrease(quantity)
        locked.save(update_fields=["reserved", "on_hand"])
        return self._record(
            MovementType.EXIT, locked.location.zone.warehouse, locked.product, locked.lot, quantity, actor,
            from_location=locked.location, reference=reference,
        )

    # ------------------------------------------------------------- ubicaciones
    @transaction.atomic
    def block_location(self, *, location: Location, reason: str, actor) -> None:
        location.block(reason, actor)

    # -------------------------------------------------------------- auxiliares
    @staticmethod
    def _check_positive(quantity: Decimal) -> None:
        if quantity <= 0:
            raise DomainError("The quantity must be greater than zero")

    @staticmethod
    def _check_location(location: Location, warehouse: Warehouse) -> None:
        if location.zone.warehouse_id != warehouse.pk:
            raise DomainError(f"Location {location.code} is not in warehouse {warehouse.code}")
        if location.is_blocked:
            raise LocationBlocked(f"Location {location.code} is blocked: {location.block_reason}")

    @staticmethod
    def _sellable_items(warehouse: Warehouse, product: Product) -> list[StockItem]:
        """Bloquea las filas candidatas en orden de clave primaria y las devuelve con la caducidad más próxima primero."""
        locked = list(
            StockItem.objects.select_for_update(of=("self",))
            .in_warehouse(warehouse.pk).sellable().filter(product=product)
            .order_by("pk").values_list("pk", flat=True)
        )
        return list(
            StockItem.objects.select_related("location", "lot").filter(pk__in=locked)
            .order_by(F("lot__expires_at").asc(nulls_last=True), "location__code")
        )

    @staticmethod
    def _get_or_create_item(location: Location, product: Product, lot) -> StockItem:
        lookup = {"location": location, "product": product, "lot": lot}
        for _ in range(2):
            try:
                return StockItem.objects.get(**lookup)
            except StockItem.DoesNotExist:
                try:
                    with transaction.atomic():
                        return StockItem.objects.create(**lookup)
                except IntegrityError:
                    continue  # otra transacción la creó antes, así que se vuelve a leer
        raise DomainError("Could not create the stock row")

    def _locked_item(self, location: Location, product: Product, lot) -> StockItem:
        item = self._get_or_create_item(location, product, lot)
        return StockItem.objects.select_for_update(of=("self",)).select_related("location").get(pk=item.pk)

    def _record(
        self, movement_type, warehouse, product, lot, quantity, actor, **extra
    ) -> StockMovement:
        movement = StockMovement.objects.create(
            warehouse=warehouse, movement_type=movement_type, product=product, lot=lot,
            quantity=quantity, actor=actor, **extra,
        )
        event = StockMovementRecorded(
            movement.pk, warehouse.pk, product.pk, movement_type.value
        )
        self._bus.publish(event)
        return movement
