"""Recuentos cíclicos: se cuenta una zona o un pasillo y un responsable aprueba las diferencias."""
from decimal import Decimal

from django.db import transaction

from alerts.models import Alert, AlertType, Severity
from common.errors import DomainError, status_label
from organizations.services import audit
from warehouses.models import Location

from .models import CountLine, CountStatus, CycleCount, MovementType, StockItem
from .services import StockSvc


class CountSvc:
    def __init__(self, stock: StockSvc | None = None) -> None:
        self._stock = stock or StockSvc()

    @transaction.atomic
    def start(self, *, warehouse, code: str, actor, zone=None, aisle: str = "") -> CycleCount:
        """Toma la foto del stock del alcance.

        Las ubicaciones se bloquean para que la foto sea coherente y para comprobar sin carreras que ningún
        otro recuento vivo las cubre: dos recuentos vivos aplicarían dos veces la misma corrección.
        """
        if zone is not None and zone.warehouse_id != warehouse.pk:
            raise DomainError("La zona no está en el almacén")
        scope = {"zone": zone} if zone is not None else {"aisle": aisle}
        count = CycleCount.objects.create(warehouse=warehouse, code=code, **scope)
        locations = Location.objects.filter(zone__warehouse=warehouse, **scope)
        locked = self._stock._lock_locations(locations.values_list("pk", flat=True))
        if CountLine.objects.filter(
            location__in=locked, count__status__in=[CountStatus.OPEN, CountStatus.PENDING_APPROVAL]
        ).exclude(count=count).exists():
            raise DomainError("Otro recuento abierto ya cubre algunas de estas ubicaciones")
        items = StockItem.objects.filter(location__in=locations).order_by("pk")
        lines = [
            CountLine(count=count, location_id=i.location_id, product_id=i.product_id, lot_id=i.lot_id,
                      expected_qty=i.on_hand)
            for i in items
        ]
        if not lines:
            raise DomainError("No hay existencias en el alcance del recuento")
        CountLine.objects.bulk_create(lines)
        audit("count.start", count, actor, warehouse.organization, warehouse_id=warehouse.pk)
        return count

    @transaction.atomic
    def submit(self, count: CycleCount, quantities: dict[str, Decimal], actor) -> CycleCount:
        locked = self._locked(count, CountStatus.OPEN)
        lines = list(locked.lines.order_by("pk"))
        known = {str(line.uuid) for line in lines}
        missing, unknown = sorted(known - quantities.keys()), sorted(quantities.keys() - known)
        if missing or unknown:
            raise DomainError(f"Faltan líneas: {missing}. Líneas desconocidas: {unknown}")
        for line in lines:
            line.counted_qty = quantities[str(line.uuid)]
        CountLine.objects.bulk_update(lines, ["counted_qty"])
        locked.counted_by = actor
        if any(line.counted_qty != line.expected_qty for line in lines):
            locked.status = CountStatus.PENDING_APPROVAL
            Alert.objects.create(
                warehouse=locked.warehouse, alert_type=AlertType.COUNT_PENDING_APPROVAL,
                severity=Severity.WARNING, target_ref=str(locked.uuid),
            )
        else:
            locked.status = CountStatus.APPROVED
        locked.save(update_fields=["status", "counted_by"])
        audit("count.submit", locked, actor, locked.warehouse.organization, warehouse_id=locked.warehouse_id)
        return locked

    @transaction.atomic
    def approve(self, count: CycleCount, actor) -> CycleCount:
        locked = self._locked(count, CountStatus.PENDING_APPROVAL)
        changed = [
            line for line in locked.lines.select_related("location").order_by("pk")
            if line.counted_qty != line.expected_qty
        ]
        # Todas las ubicaciones de golpe y en orden de pk, y luego las filas también en ese orden.
        ids = {line.location_id for line in changed}
        self._stock._lock_locations(ids)
        # Quien aprueba solo tiene rol en el almacén del recuento, y una ubicación, o su zona, pudo pasar a otro con
        # el recuento abierto. Con las ubicaciones ya bloqueadas, una consulta nueva relee y bloquea sus zonas: ve los
        # traslados confirmados mientras tanto, y ninguno más se confirma hasta el commit.
        moved = sorted(
            loc.code for loc in Location.objects.select_related("zone").select_for_update(no_key=True, of=("zone",))
            .filter(pk__in=ids) if loc.zone.warehouse_id != locked.warehouse_id
        )
        if moved:
            raise DomainError(
                f"Estas ubicaciones ya no están en el almacén del recuento: {', '.join(moved)}. Recházalo para repetirlo."
            )
        rows = sorted(
            ((self._stock._get_or_create_item(l.location, l.product, l.lot), l) for l in changed),
            key=lambda row: row[0].pk,
        )
        for item, line in rows:
            # Si ya no se puede bajar (stock reservado o movido), la aprobación entera se deshace con un 400.
            self._stock.adjust(
                item, line.counted_qty - line.expected_qty, actor, f"Recuento {locked.code}",
                movement_type=MovementType.COUNT_CORRECTION,
            )
        locked.status = CountStatus.APPROVED
        locked.approved_by = actor
        locked.save(update_fields=["status", "approved_by"])
        self._resolve_alert(locked)
        audit("count.approve", locked, actor, locked.warehouse.organization, warehouse_id=locked.warehouse_id)
        return locked

    @transaction.atomic
    def reject(self, count: CycleCount, actor, reason: str) -> tuple[CycleCount, CycleCount | None]:
        """Rechaza el recuento y abre otro igual, con una foto nueva, para repetirlo.

        Si al alcance ya no le quedan existencias en el almacén (su zona o sus ubicaciones pasaron a otro), no hay
        nada que repetir y solo se rechaza: si no, un recuento que approve no acepta se quedaría sin salida.
        """
        locked = self._locked(count, CountStatus.PENDING_APPROVAL)
        locked.status = CountStatus.REJECTED
        locked.rejection_reason = reason
        locked.save(update_fields=["status", "rejection_reason"])
        self._resolve_alert(locked)
        scope = {"zone": locked.zone} if locked.zone is not None else {"aisle": locked.aisle}
        recount = None
        if StockItem.objects.filter(location__in=Location.objects.filter(zone__warehouse=locked.warehouse, **scope)).exists():
            n = 1
            while CycleCount.objects.filter(warehouse=locked.warehouse, code=f"{locked.code}-R{n}").exists():
                n += 1
            recount = self.start(
                warehouse=locked.warehouse, code=f"{locked.code}-R{n}", actor=actor, zone=locked.zone, aisle=locked.aisle
            )
        audit("count.reject", locked, actor, locked.warehouse.organization, warehouse_id=locked.warehouse_id)
        return locked, recount

    # -------------------------------------------------------------- auxiliares
    @staticmethod
    def _locked(count: CycleCount, expected: str) -> CycleCount:
        locked = (
            CycleCount.objects.select_for_update(of=("self",))
            .select_related("warehouse__organization", "zone").get(pk=count.pk)
        )
        if locked.status != expected:
            raise DomainError(f"El recuento está en estado {status_label(locked.status)}, no {status_label(expected)}")
        return locked

    @staticmethod
    def _resolve_alert(count: CycleCount) -> None:
        for alert in Alert.objects.filter(
            alert_type=AlertType.COUNT_PENDING_APPROVAL, target_ref=str(count.uuid), resolved_at__isnull=True
        ):
            alert.resolve()
