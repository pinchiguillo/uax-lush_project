"""Servicios de aplicación del módulo de inventario. Todo cambio de stock pasa por aquí."""
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.db.models import F
from django.utils import timezone

from catalog.models import Lot, Product
from common.errors import DomainError, status_label
from common.events import EventBus, bus as default_bus
from transfers.models import TransferLine, TransferStatus
from warehouses.models import Location, LocationStatus, Warehouse

from .events import StockMovementRecorded
from .models import MovementType, StockItem, StockMovement, StockStatus


class InsufficientStock(DomainError):
    def __init__(self, sku: str, requested: Decimal, available: Decimal):
        super().__init__(f"{sku}: se piden {requested} y hay {available}")


class NoSingleLocation(DomainError):
    def __init__(self, sku: str, requested: Decimal, largest: Decimal):
        super().__init__(f"{sku}: ninguna ubicación tiene {requested}; la mayor tiene {largest}")


class LocationBlocked(DomainError):
    pass


class LotExpiryMismatch(DomainError):
    pass


class StockSvc:
    """Orden de bloqueo en todas las operaciones: primero las ubicaciones y después las
    filas de stock, cada grupo en orden de clave primaria. Así ninguna pareja de
    operaciones se interbloquea, y un block_location espera a las operaciones en curso
    sobre esa ubicación (y ellas a él)."""

    def __init__(self, bus: EventBus = default_bus) -> None:
        self._bus = bus

    # --------------------------------------------------------------- entradas
    @transaction.atomic
    def register_entry(
        self, *, warehouse: Warehouse, sku: str, quantity: Decimal, location: Location, actor,
        lot_code: str = "", expires_at=None, reference: str = "", movement_type=MovementType.ENTRY,
    ) -> StockMovement:
        self._check_positive(quantity)
        location = self._lock_location(location, warehouse)
        product = Product.objects.get(organization=warehouse.organization, sku=sku)
        lot = None
        if lot_code:
            lot, _ = Lot.objects.get_or_create(
                product=product, lot_code=lot_code, defaults={"expires_at": expires_at}
            )
            if expires_at and lot.expires_at != expires_at:
                if lot.expires_at:
                    raise LotExpiryMismatch(f"El lote {lot_code} caduca el {lot.expires_at}, no el {expires_at}")
                # Solo se bloquea el lote si hay que rellenarlo (y después de la ubicación, nunca antes): así
                # las entradas que no lo modifican no retienen su bloqueo hasta el commit. no_key: no frena
                # las filas de stock que lo referencian con clave ajena.
                lot = Lot.objects.select_for_update(of=("self",), no_key=True).get(pk=lot.pk)
                if not lot.expires_at:
                    self._check_can_fill_expiry(lot, warehouse, expires_at)
                    lot.expires_at = expires_at
                    lot.save(update_fields=["expires_at"])
                elif lot.expires_at != expires_at:
                    raise LotExpiryMismatch(f"El lote {lot_code} caduca el {lot.expires_at}, no el {expires_at}")
        item = self._locked_item(location, product, lot)
        item.increase(quantity)
        item.save(update_fields=["on_hand"])
        return self._record(
            movement_type, warehouse, product, lot, quantity, actor,
            to_location=location, reference=reference,
        )

    @staticmethod
    def _check_can_fill_expiry(lot: Lot, warehouse: Warehouse, expires_at) -> None:
        """Rellenar la caducidad de un lote existente afecta a todos los almacenes que lo tienen.

        Editar un lote exige MANAGER de la organización; una entrada de un almacén no debe poder saltárselo.
        """
        if expires_at < timezone.localdate():
            raise DomainError(f"El lote {lot.lot_code} no puede quedar con una caducidad ya pasada ({expires_at})")
        elsewhere = StockItem.objects.filter(lot=lot, on_hand__gt=0).exclude(location__zone__warehouse=warehouse)
        # Lo recogido ya no está en el origen ni aún en el destino: sin esto, el destino heredaría la caducidad.
        in_transit = TransferLine.objects.filter(
            transfer__status=TransferStatus.IN_TRANSIT, reserved_item__lot=lot
        ).exclude(transfer__target_warehouse=warehouse)
        if elsewhere.exists() or in_transit.exists():
            raise DomainError(
                f"El lote {lot.lot_code} tiene existencias en otros almacenes: su caducidad la fija un gestor de la organización"
            )

    # ---------------------------------------------------------------- salidas
    @transaction.atomic
    def register_exit(
        self, *, warehouse: Warehouse, sku: str, quantity: Decimal, actor, reference: str = ""
    ) -> list[StockMovement]:
        """Saca la cantidad de tantas ubicaciones como haga falta, empezando por la caducidad más próxima."""
        self._check_positive(quantity)
        product = Product.objects.get(organization=warehouse.organization, sku=sku)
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
            raise DomainError("El origen y el destino son la misma ubicación")
        # El origen también se bloquea: si alguien lo bloquea a la vez, available lo verá.
        locations = self._lock_locations([source.location_id, to_location.pk])
        to_location = locations[to_location.pk]
        self._check_location(to_location, warehouse)
        destination = self._get_or_create_item(to_location, source.product, source.lot)
        rows = {
            row.pk: row
            for row in StockItem.objects.select_for_update(of=("self",))
            .select_related("location").filter(pk__in=[source.pk, destination.pk]).order_by("pk")
        }
        source, destination = rows[source.pk], rows[destination.pk]
        # No usa available: la ubicación bloqueada de origen se puede vaciar y un lote caducado
        # se puede apartar. Solo cuentan el estado y lo reservado.
        movable = source.on_hand - source.reserved if source.status == StockStatus.AVAILABLE else Decimal("0")
        if quantity > movable:
            raise InsufficientStock(source.product.sku, quantity, movable)
        # Hay una sola fila por (ubicación, producto, lote): sumar a una retenida
        # retendría en silencio unidades que estaban disponibles.
        if destination.status != source.status:
            raise DomainError(
                f"Las existencias de {to_location.code} están en estado {status_label(destination.status)}; no pueden recibir existencias en estado {status_label(source.status)}"
            )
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
        items = self._sellable_items(warehouse, product)
        for item in items:
            if item.available >= quantity:
                item.reserve(quantity)
                item.save(update_fields=["reserved"])
                return item
        # El total sale de las filas ya bloqueadas, no de otra consulta que otra petición pueda cambiar.
        amounts = [item.available for item in items]
        total = sum(amounts, Decimal("0"))
        if total < quantity:
            raise InsufficientStock(product.sku, quantity, total)
        raise NoSingleLocation(product.sku, quantity, max(amounts))

    @transaction.atomic
    def release(self, *, item: StockItem, quantity: Decimal) -> None:
        locked = StockItem.objects.select_for_update().get(pk=item.pk)
        locked.release(quantity)
        locked.save(update_fields=["reserved"])

    @transaction.atomic
    def consume_reserved(
        self, *, item: StockItem, quantity: Decimal, actor, reference: str = "", movement_type=MovementType.EXIT
    ) -> StockMovement:
        """Convierte una reserva en una salida."""
        self._lock_locations([item.location_id])
        locked = StockItem.objects.select_for_update(of=("self",)).select_related("location__zone").get(pk=item.pk)
        # Una reserva hecha antes de bloquear la ubicación o retener el stock no puede salir.
        if locked.location.is_blocked:
            raise LocationBlocked(f"La ubicación {locked.location.code} está bloqueada: {locked.location.block_reason}")
        if locked.status != StockStatus.AVAILABLE:
            raise DomainError(f"Las existencias están en estado {status_label(locked.status)} y no pueden salir")
        locked.release(quantity)
        locked.decrease(quantity)
        locked.save(update_fields=["reserved", "on_hand"])
        return self._record(
            movement_type, locked.location.zone.warehouse, locked.product, locked.lot, quantity, actor,
            from_location=locked.location, reference=reference,
        )

    # ------------------------------------------------------------- ubicaciones
    @transaction.atomic
    def block_location(self, *, location: Location, reason: str, actor) -> None:
        # Espera a que acaben las operaciones que ya tienen la ubicación bloqueada.
        self._lock_locations([location.pk])
        location.block(reason, actor)

    @transaction.atomic
    def unblock_location(self, *, location: Location, actor) -> None:
        self._lock_locations([location.pk])
        location.unblock()

    # ------------------------------------------------------------------ estado
    @transaction.atomic
    def set_item_status(self, item: StockItem, status: str, actor) -> StockItem:
        self._lock_locations([item.location_id])
        locked = StockItem.objects.select_for_update(of=("self",)).select_related("location").get(pk=item.pk)
        locked.status = status
        locked.save(update_fields=["status"])
        return locked

    # ----------------------------------------------------------------- ajustes
    @transaction.atomic
    def adjust(
        self, item: StockItem, delta: Decimal, actor, justification: str, movement_type=MovementType.ADJUSTMENT
    ) -> StockMovement:
        """Corrige la cantidad de una fila: sube con delta > 0 y baja, sin tocar lo reservado, con delta < 0."""
        if delta == 0:
            raise DomainError("El ajuste no puede ser cero")
        self._lock_locations([item.location_id])
        locked = (
            StockItem.objects.select_for_update(of=("self",))
            .select_related("location__zone__warehouse", "product", "lot").get(pk=item.pk)
        )
        place = {"to_location": locked.location} if delta > 0 else {"from_location": locked.location}
        (locked.increase if delta > 0 else locked.decrease)(abs(delta))
        locked.save(update_fields=["on_hand"])
        return self._record(
            movement_type, locked.location.zone.warehouse, locked.product, locked.lot, abs(delta),
            actor, justification=justification, **place,
        )

    # -------------------------------------------------------------- auxiliares
    @staticmethod
    def _check_positive(quantity: Decimal) -> None:
        if quantity <= 0:
            raise DomainError("La cantidad debe ser mayor que cero")

    @staticmethod
    def _check_location(location: Location, warehouse: Warehouse) -> None:
        if location.zone.warehouse_id != warehouse.pk:
            raise DomainError(f"La ubicación {location.code} no está en el almacén {warehouse.code}")
        if location.is_blocked:
            raise LocationBlocked(f"La ubicación {location.code} está bloqueada: {location.block_reason}")

    @staticmethod
    def _lock_locations(ids) -> dict:
        """Bloquea las ubicaciones en orden de clave primaria y las devuelve releídas de la base de datos."""
        return {
            location.pk: location
            for location in Location.objects.select_for_update(of=("self",)).select_related("zone")
            .filter(pk__in=set(ids)).order_by("pk")
        }

    def _lock_location(self, location: Location, warehouse: Warehouse) -> Location:
        # El objeto que pasa quien llama puede estar desfasado: se comprueba la versión bloqueada.
        locked = self._lock_locations([location.pk])[location.pk]
        self._check_location(locked, warehouse)
        return locked

    def _sellable_items(self, warehouse: Warehouse, product: Product) -> list[StockItem]:
        """Bloquea las ubicaciones y las filas candidatas y las devuelve con la caducidad más próxima primero."""
        candidates = StockItem.objects.in_warehouse(warehouse.pk).sellable().filter(product=product)
        # Primero las ubicaciones: un bloqueo de ubicación que llegue a la vez espera, o la deja
        # fuera porque se vuelve a filtrar por estado una vez bloqueada.
        location_ids = [
            pk for pk, location in self._lock_locations(candidates.values_list("location_id", flat=True)).items()
            if location.status == LocationStatus.AVAILABLE
        ]
        locked = list(
            StockItem.objects.select_for_update(of=("self",))
            .filter(pk__in=candidates.filter(location_id__in=location_ids).values("pk"))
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
        raise DomainError("No se ha podido crear la fila de existencias")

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
