import time
from datetime import date, timedelta
from decimal import Decimal

from django.db import connection, transaction
from django.test import TestCase, skipUnlessDBFeature
from django.utils import timezone

from common.errors import DomainError
from common.events import EventBus
from common.testing import (
    CommittingTestCase, make_location, make_lot, make_organization, make_product, make_user, make_warehouse, run_race,
)
from inventory.events import StockMovementRecorded
from inventory.adjustments import AdjustmentSvc
from inventory.counts import CountSvc
from inventory.models import (
    AdjustmentReason, CountStatus, CycleCount, MovementType, StockAdjustment, StockItem, StockMovement, StockStatus,
)
from inventory.services import InsufficientStock, LocationBlocked, LotExpiryMismatch, NoSingleLocation, StockSvc
from catalog.models import Lot
from transfers.models import Transfer, TransferLine, TransferStatus
from warehouses.models import Location

D = Decimal


class StockServiceTests(TestCase):
    def setUp(self):
        self.events = []
        self.bus = EventBus()
        self.bus.subscribe(StockMovementRecorded, self.events.append)
        self.svc = StockSvc(self.bus)
        self.user = make_user()
        self.wh = make_warehouse()
        self.a1 = make_location(self.wh, "WH1-A-01")
        self.a2 = make_location(self.wh, "WH1-A-02")
        self.product = make_product()

    def enter(self, quantity, location=None, **extra):
        return self.svc.register_entry(
            warehouse=self.wh, sku="SKU-1", quantity=D(quantity), location=location or self.a1,
            actor=self.user, **extra,
        )

    def test_entry_adds_stock_records_the_movement_and_publishes_the_event(self):
        movement = self.enter("10")
        item = StockItem.objects.get(location=self.a1, product=self.product)
        self.assertEqual(item.on_hand, D("10"))
        self.assertEqual((movement.movement_type, movement.to_location, movement.from_location),
                         (MovementType.ENTRY, self.a1, None))
        self.assertEqual(self.events, [StockMovementRecorded(movement.pk, self.wh.pk, self.product.pk, "ENTRY")])

    def test_entries_add_up_in_the_same_row(self):
        self.enter("4")
        self.enter("6")
        self.assertEqual(StockItem.objects.get(location=self.a1).on_hand, D("10"))
        self.assertEqual(StockMovement.objects.count(), 2)

    def test_entry_in_a_blocked_location_is_refused(self):
        self.a1.block("Damaged rack", self.user)
        with self.assertRaises(LocationBlocked):
            self.enter("1")
        self.assertFalse(StockMovement.objects.exists())

    def test_entry_in_a_location_of_another_warehouse_is_refused(self):
        other = make_location(make_warehouse("WH2"), "WH2-A-01")
        with self.assertRaises(DomainError):
            self.enter("1", location=other)

    def test_exit_takes_the_earliest_expiry_first_across_lots(self):
        make_lot(self.product, "L-JAN", date(2027, 1, 31))
        make_lot(self.product, "L-MAR", date(2027, 3, 31))
        self.enter("5", location=self.a1, lot_code="L-MAR")
        self.enter("5", location=self.a2, lot_code="L-JAN")
        movements = self.svc.register_exit(warehouse=self.wh, sku="SKU-1", quantity=D("7"), actor=self.user)
        self.assertEqual([(m.lot.lot_code, m.quantity) for m in movements], [("L-JAN", D("5")), ("L-MAR", D("2"))])
        self.assertEqual(StockItem.objects.get(location=self.a2).on_hand, D("0"))
        self.assertEqual(StockItem.objects.get(location=self.a1).on_hand, D("3"))

    def test_exit_with_not_enough_stock_changes_nothing(self):
        self.enter("5")
        before = len(self.events)
        with self.assertRaises(InsufficientStock):
            self.svc.register_exit(warehouse=self.wh, sku="SKU-1", quantity=D("6"), actor=self.user)
        self.assertEqual(StockItem.objects.get(location=self.a1).on_hand, D("5"))
        self.assertEqual(len(self.events), before)

    def test_exit_ignores_stock_in_blocked_locations(self):
        self.enter("5", location=self.a1)
        self.enter("5", location=self.a2)
        self.svc.block_location(location=self.a1, reason="Inspection", actor=self.user)
        with self.assertRaises(InsufficientStock):
            self.svc.register_exit(warehouse=self.wh, sku="SKU-1", quantity=D("6"), actor=self.user)

    def test_relocation_moves_the_quantity_between_locations(self):
        self.enter("10")
        item = StockItem.objects.get(location=self.a1)
        movement = self.svc.relocate(stock_item_id=item.pk, to_location=self.a2, quantity=D("4"), actor=self.user)
        self.assertEqual(StockItem.objects.get(location=self.a1).on_hand, D("6"))
        self.assertEqual(StockItem.objects.get(location=self.a2).on_hand, D("4"))
        self.assertEqual((movement.from_location, movement.to_location), (self.a1, self.a2))

    def test_relocation_cannot_move_reserved_stock(self):
        self.enter("10")
        self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("8"))
        item = StockItem.objects.get(location=self.a1)
        with self.assertRaises(InsufficientStock):
            self.svc.relocate(stock_item_id=item.pk, to_location=self.a2, quantity=D("5"), actor=self.user)

    def test_release_returns_the_quantity_to_available(self):
        self.enter("10")
        item = self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("8"))
        self.svc.release(item=item, quantity=D("3"))
        item.refresh_from_db()
        self.assertEqual((item.on_hand, item.reserved), (D("10"), D("5")))
        self.assertEqual(item.available, D("5"))

    def test_release_more_than_reserved_is_refused_and_changes_nothing(self):
        self.enter("10")
        item = self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("2"))
        with self.assertRaisesMessage(DomainError, "No se puede liberar más que la cantidad reservada"):
            self.svc.release(item=item, quantity=D("3"))
        item.refresh_from_db()
        self.assertEqual((item.on_hand, item.reserved), (D("10"), D("2")))

    def test_exit_publishes_one_event_per_movement(self):
        make_lot(self.product, "L-JAN", date(2027, 1, 31))
        make_lot(self.product, "L-MAR", date(2027, 3, 31))
        self.enter("5", location=self.a1, lot_code="L-MAR")
        self.enter("5", location=self.a2, lot_code="L-JAN")
        self.events.clear()
        movements = self.svc.register_exit(warehouse=self.wh, sku="SKU-1", quantity=D("7"), actor=self.user)
        self.assertEqual(len(movements), 2)
        self.assertEqual(
            self.events,
            [StockMovementRecorded(m.pk, self.wh.pk, self.product.pk, "EXIT") for m in movements],
        )

    def test_relocation_publishes_its_event(self):
        self.enter("10")
        item = StockItem.objects.get(location=self.a1)
        self.events.clear()
        movement = self.svc.relocate(stock_item_id=item.pk, to_location=self.a2, quantity=D("4"), actor=self.user)
        self.assertEqual(self.events, [StockMovementRecorded(movement.pk, self.wh.pk, self.product.pk, "RELOCATION")])

    def test_entry_fills_an_empty_expiry_of_an_existing_lot(self):
        lot = make_lot(self.product, "L1")
        self.enter("1", lot_code="L1", expires_at=date(2030, 1, 1))
        lot.refresh_from_db()
        self.assertEqual(lot.expires_at, date(2030, 1, 1))

    def test_entry_cannot_fill_the_expiry_of_a_lot_that_has_stock_in_another_warehouse(self):
        # Los lotes son de la organización: una entrada de un almacén no fija la caducidad de los demás.
        lot = make_lot(self.product, "L1")
        other = make_warehouse("WH2")
        StockItem.objects.create(location=make_location(other, "WH2-A-01"), product=self.product, lot=lot, on_hand=D("5"))
        with self.assertRaisesMessage(DomainError, "existencias en otros almacenes"):
            self.enter("1", lot_code="L1", expires_at=date(2030, 1, 1))
        lot.refresh_from_db()
        self.assertIsNone(lot.expires_at)
        self.assertFalse(StockMovement.objects.exists())

    def in_transit(self, lot, source, target):
        # Recogido: el origen queda a 0 y el destino aún no lo tiene.
        item = StockItem.objects.create(location=make_location(source, f"{source.code}-A-09"), product=self.product,
                                        lot=lot, on_hand=D("0"))
        transfer = Transfer.objects.create(organization=self.wh.organization, code="TR-1", source_warehouse=source,
                                           target_warehouse=target, status=TransferStatus.IN_TRANSIT)
        TransferLine.objects.create(transfer=transfer, product=self.product, quantity=D("5"), reserved_item=item,
                                    target_location=make_location(target, f"{target.code}-A-08"))

    def test_entry_cannot_fill_the_expiry_of_a_lot_in_transit_to_another_warehouse(self):
        lot = make_lot(self.product, "L1")
        org = self.wh.organization
        self.in_transit(lot, make_warehouse("WH2", org), make_warehouse("WH3", org))
        with self.assertRaisesMessage(DomainError, "existencias en otros almacenes"):
            self.enter("1", lot_code="L1", expires_at=date(2030, 1, 1))
        lot.refresh_from_db()
        self.assertIsNone(lot.expires_at)

    def test_entry_can_fill_the_expiry_of_a_lot_in_transit_to_this_warehouse(self):
        lot = make_lot(self.product, "L1")
        self.in_transit(lot, make_warehouse("WH2", self.wh.organization), self.wh)
        self.enter("1", lot_code="L1", expires_at=date(2030, 1, 1))
        lot.refresh_from_db()
        self.assertEqual(lot.expires_at, date(2030, 1, 1))

    def test_entry_can_fill_the_expiry_of_a_lot_whose_stock_is_only_in_this_warehouse(self):
        lot = make_lot(self.product, "L1")
        StockItem.objects.create(location=self.a2, product=self.product, lot=lot, on_hand=D("5"))
        other = make_warehouse("WH2")
        StockItem.objects.create(location=make_location(other, "WH2-A-01"), product=self.product, lot=lot, on_hand=D("0"))
        self.enter("1", lot_code="L1", expires_at=date(2030, 1, 1))
        lot.refresh_from_db()
        self.assertEqual(lot.expires_at, date(2030, 1, 1))

    def test_entry_cannot_fill_an_empty_expiry_with_a_past_date(self):
        lot = make_lot(self.product, "L1")
        yesterday = timezone.localdate() - timedelta(days=1)
        with self.assertRaisesMessage(DomainError, "una caducidad ya pasada"):
            self.enter("1", lot_code="L1", expires_at=yesterday)
        lot.refresh_from_db()
        self.assertIsNone(lot.expires_at)

    def test_entry_with_a_different_expiry_is_refused_and_changes_nothing(self):
        lot = make_lot(self.product, "L1", date(2030, 1, 1))
        with self.assertRaisesMessage(LotExpiryMismatch, "El lote L1 caduca el 2030-01-01, no el 2031-01-01"):
            self.enter("1", lot_code="L1", expires_at=date(2031, 1, 1))
        lot.refresh_from_db()
        self.assertEqual(lot.expires_at, date(2030, 1, 1))
        self.assertFalse(StockItem.objects.filter(on_hand__gt=0).exists())
        self.assertFalse(StockMovement.objects.exists())

    def test_entry_without_expiry_keeps_the_stored_one(self):
        lot = make_lot(self.product, "L1", date(2030, 1, 1))
        self.enter("1", lot_code="L1")
        lot.refresh_from_db()
        self.assertEqual(lot.expires_at, date(2030, 1, 1))

    def test_entry_with_the_same_expiry_is_accepted(self):
        make_lot(self.product, "L1", date(2030, 1, 1))
        self.enter("1", lot_code="L1", expires_at=date(2030, 1, 1))
        self.assertEqual(StockItem.objects.get(lot__lot_code="L1").on_hand, D("1"))

    def test_relocation_can_empty_a_blocked_location(self):
        self.enter("10")
        item = StockItem.objects.get(location=self.a1)
        self.svc.block_location(location=self.a1, reason="Damaged rack", actor=self.user)
        self.svc.relocate(stock_item_id=item.pk, to_location=self.a2, quantity=D("10"), actor=self.user)
        self.assertEqual(StockItem.objects.get(location=self.a1).on_hand, D("0"))
        self.assertEqual(StockItem.objects.get(location=self.a2).on_hand, D("10"))
        self.assertTrue(Location.objects.get(pk=self.a1.pk).is_blocked)

    def test_an_expired_lot_can_still_be_relocated(self):
        # No se puede vender, pero sí apartar: relocate no mira la caducidad.
        self.enter("6", lot_code="OLD", expires_at=timezone.localdate() - timedelta(days=1))
        item = StockItem.objects.get(location=self.a1)
        self.assertEqual(item.available, D("0"))
        self.svc.relocate(stock_item_id=item.pk, to_location=self.a2, quantity=D("6"), actor=self.user)
        self.assertEqual(StockItem.objects.get(location=self.a2).on_hand, D("6"))

    def test_relocation_from_a_blocked_location_cannot_move_reserved_units(self):
        self.enter("10")
        self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("8"))
        item = StockItem.objects.get(location=self.a1)
        self.svc.block_location(location=self.a1, reason="Damaged rack", actor=self.user)
        with self.assertRaisesMessage(InsufficientStock, "se piden 5 y hay 2"):
            self.svc.relocate(stock_item_id=item.pk, to_location=self.a2, quantity=D("5"), actor=self.user)
        self.svc.relocate(stock_item_id=item.pk, to_location=self.a2, quantity=D("2"), actor=self.user)

    def test_relocation_into_a_blocked_location_is_still_refused(self):
        self.enter("10")
        item = StockItem.objects.get(location=self.a1)
        self.svc.block_location(location=self.a2, reason="Damaged rack", actor=self.user)
        with self.assertRaises(LocationBlocked):
            self.svc.relocate(stock_item_id=item.pk, to_location=self.a2, quantity=D("1"), actor=self.user)

    def expired_and_fresh(self):
        today = timezone.localdate()
        make_lot(self.product, "L-OLD", today - timedelta(days=1))
        make_lot(self.product, "L-NEW", today + timedelta(days=30))
        self.enter("5", location=self.a1, lot_code="L-OLD")
        self.enter("5", location=self.a2, lot_code="L-NEW")

    def test_exit_skips_expired_lots(self):
        self.expired_and_fresh()
        movements = self.svc.register_exit(warehouse=self.wh, sku="SKU-1", quantity=D("3"), actor=self.user)
        self.assertEqual([m.lot.lot_code for m in movements], ["L-NEW"])
        with self.assertRaises(InsufficientStock):
            self.svc.register_exit(warehouse=self.wh, sku="SKU-1", quantity=D("3"), actor=self.user)

    def test_a_lot_expiring_today_is_still_sellable(self):
        make_lot(self.product, "L-TODAY", timezone.localdate())
        self.enter("5", lot_code="L-TODAY")
        movements = self.svc.register_exit(warehouse=self.wh, sku="SKU-1", quantity=D("2"), actor=self.user)
        self.assertEqual([m.lot.lot_code for m in movements], ["L-TODAY"])

    def test_reserve_skips_expired_lots(self):
        self.expired_and_fresh()
        item = self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("3"))
        self.assertEqual(item.lot.lot_code, "L-NEW")
        with self.assertRaises(InsufficientStock):
            self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("3"))

    def test_available_total_and_item_available_ignore_expired_lots(self):
        self.expired_and_fresh()
        qs = StockItem.objects.in_warehouse(self.wh.pk).filter(product=self.product)
        self.assertEqual(qs.available_total(), D("5"))
        old = qs.select_related("lot", "location").get(lot__lot_code="L-OLD")
        self.assertEqual(old.available, D("0"))

    def test_a_reservation_made_before_expiry_can_still_be_consumed(self):
        lot = make_lot(self.product, "L-SOON", timezone.localdate() + timedelta(days=1))
        self.enter("5", lot_code="L-SOON")
        item = self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("3"))
        lot.expires_at = timezone.localdate() - timedelta(days=1)
        lot.save()
        self.svc.consume_reserved(item=item, quantity=D("3"), actor=self.user)
        item.refresh_from_db()
        self.assertEqual((item.on_hand, item.reserved), (D("2"), D("0")))

    def test_reserve_reports_no_single_location_when_the_total_would_cover_it(self):
        self.enter("4", location=self.a1)
        self.enter("3", location=self.a2)
        with self.assertRaisesMessage(NoSingleLocation, "SKU-1: ninguna ubicación tiene 6; la mayor tiene 4"):
            self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("6"))

    def test_reserve_reports_the_total_when_it_does_not_cover_it(self):
        self.enter("4", location=self.a1)
        self.enter("3", location=self.a2)
        with self.assertRaisesMessage(InsufficientStock, "SKU-1: se piden 8 y hay 7"):
            self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("8"))

    def test_reservation_lowers_the_available_quantity_but_not_the_stock(self):
        self.enter("10")
        item = self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("3"))
        item.refresh_from_db()
        self.assertEqual((item.on_hand, item.reserved, item.available), (D("10"), D("3"), D("7")))
        with self.assertRaises(InsufficientStock):
            self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("8"))

    def test_consuming_a_reservation_creates_an_exit(self):
        self.enter("10")
        item = self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("3"))
        movement = self.svc.consume_reserved(item=item, quantity=D("3"), actor=self.user, reference="ORD-1")
        item.refresh_from_db()
        self.assertEqual((item.on_hand, item.reserved), (D("7"), D("0")))
        self.assertEqual((movement.movement_type, movement.reference), (MovementType.EXIT, "ORD-1"))

    def test_relocation_into_held_stock_is_refused(self):
        # Solo hay una fila por (ubicación, producto, lote): sumarle stock disponible lo retendría.
        self.enter("5", location=self.a1)
        self.enter("1", location=self.a2)
        StockItem.objects.filter(location=self.a2).update(status=StockStatus.QC_HOLD)
        item = StockItem.objects.get(location=self.a1)
        with self.assertRaises(DomainError):
            self.svc.relocate(stock_item_id=item.pk, to_location=self.a2, quantity=D("4"), actor=self.user)
        self.assertEqual(StockItem.objects.get(location=self.a1).on_hand, D("5"))
        self.assertEqual(StockItem.objects.get(location=self.a2).on_hand, D("1"))

    def test_a_stale_location_object_does_not_skip_the_block(self):
        self.enter("5", location=self.a1)
        stale = Location.objects.get(pk=self.a2.pk)
        self.svc.block_location(location=self.a2, reason="Damaged rack", actor=self.user)
        item = StockItem.objects.get(location=self.a1)
        with self.assertRaises(LocationBlocked):
            self.enter("1", location=stale)
        with self.assertRaises(LocationBlocked):
            self.svc.relocate(stock_item_id=item.pk, to_location=stale, quantity=D("2"), actor=self.user)
        self.assertFalse(StockItem.objects.filter(location=self.a2, on_hand__gt=0).exists())

    def test_a_reservation_cannot_be_consumed_once_the_location_is_blocked(self):
        self.enter("10")
        item = self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("3"))
        self.svc.block_location(location=self.a1, reason="Contaminated", actor=self.user)
        with self.assertRaises(LocationBlocked):
            self.svc.consume_reserved(item=item, quantity=D("3"), actor=self.user)
        item.refresh_from_db()
        self.assertEqual((item.on_hand, item.reserved), (D("10"), D("3")))

    def test_a_reservation_of_held_stock_cannot_be_consumed(self):
        self.enter("10")
        item = self.svc.reserve(warehouse=self.wh, product=self.product, quantity=D("3"))
        StockItem.objects.filter(pk=item.pk).update(status=StockStatus.QC_HOLD)
        with self.assertRaises(DomainError):
            self.svc.consume_reserved(item=item, quantity=D("3"), actor=self.user)
        item.refresh_from_db()
        self.assertEqual(item.on_hand, D("10"))


@skipUnlessDBFeature("has_select_for_update")
class ConcurrencyTests(CommittingTestCase):
    """Dos compradores se llevan las últimas unidades a la vez. Solo uno puede ganar."""

    def test_concurrent_exits_never_oversell(self):
        import threading

        user = make_user()
        wh = make_warehouse()
        loc = make_location(wh, "WH1-A-01")
        make_product()
        StockSvc().register_entry(warehouse=wh, sku="SKU-1", quantity=D("5"), location=loc, actor=user)
        results = []

        def take():
            try:
                StockSvc().register_exit(warehouse=wh, sku="SKU-1", quantity=D("3"), actor=user)
                results.append("ok")
            except InsufficientStock:
                results.append("refused")
            finally:
                connection.close()

        threads = [threading.Thread(target=take) for _ in range(4)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(sorted(results), ["ok", "refused", "refused", "refused"])
        self.assertEqual(StockItem.objects.get(location=loc).on_hand, D("2"))

    def test_concurrent_entries_of_a_new_lot_with_different_expiries(self):
        import threading

        user = make_user()
        wh = make_warehouse()
        locs = [make_location(wh, "WH1-A-01"), make_location(wh, "WH1-A-02")]
        make_product()
        expiries = [date(2030, 1, 1), date(2031, 1, 1)]
        results, barrier = [], threading.Barrier(2)

        def enter(loc, expires):
            try:
                barrier.wait(5)
                StockSvc().register_entry(
                    warehouse=wh, sku="SKU-1", quantity=D("1"), location=loc, actor=user,
                    lot_code="L1", expires_at=expires,
                )
                results.append(expires)
            except LotExpiryMismatch:
                results.append("refused")
            finally:
                connection.close()

        threads = [threading.Thread(target=enter, args=(l, e)) for l, e in zip(locs, expiries)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        winner = next(r for r in results if r != "refused")
        self.assertEqual(sorted(map(str, results)), sorted([str(winner), "refused"]))
        self.assertEqual(Lot.objects.get(lot_code="L1").expires_at, winner)
        self.assertEqual(StockMovement.objects.count(), 1)

    def test_concurrent_entries_of_an_existing_lot_without_expiry_with_different_expiries(self):
        import threading

        user = make_user()
        wh = make_warehouse()
        locs = [make_location(wh, "WH1-A-01"), make_location(wh, "WH1-A-02")]
        make_lot(make_product(), "L1")
        expiries = [date(2030, 1, 1), date(2031, 1, 1)]
        results, barrier = [], threading.Barrier(2)

        def enter(loc, expires):
            try:
                barrier.wait(5)
                StockSvc().register_entry(
                    warehouse=wh, sku="SKU-1", quantity=D("1"), location=loc, actor=user,
                    lot_code="L1", expires_at=expires,
                )
                results.append(expires)
            except LotExpiryMismatch:
                results.append("refused")
            finally:
                connection.close()

        threads = [threading.Thread(target=enter, args=(l, e)) for l, e in zip(locs, expiries)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        winner = next(r for r in results if r != "refused")
        self.assertEqual(sorted(map(str, results)), sorted([str(winner), "refused"]))
        self.assertEqual(Lot.objects.get(lot_code="L1").expires_at, winner)
        self.assertEqual(StockMovement.objects.count(), 1)

    def test_block_location_waits_for_an_entry_in_progress(self):
        import threading

        user = make_user()
        wh = make_warehouse()
        loc = make_location(wh, "WH1-A-01")
        make_product()
        entry_holds_lock, order = threading.Event(), []

        def entry():
            try:
                with transaction.atomic():
                    StockSvc().register_entry(warehouse=wh, sku="SKU-1", quantity=D("5"), location=loc, actor=user)
                    entry_holds_lock.set()
                    time.sleep(0.5)  # el bloqueo de ubicación llega mientras la entrada no ha hecho commit
                order.append("entry")
            finally:
                connection.close()

        def block():
            try:
                entry_holds_lock.wait(5)
                StockSvc().block_location(location=Location.objects.get(pk=loc.pk), reason="Inspection", actor=user)
                order.append("block")
            finally:
                connection.close()

        threads = [threading.Thread(target=entry), threading.Thread(target=block)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(order, ["entry", "block"])
        with self.assertRaises(LocationBlocked):
            StockSvc().register_entry(warehouse=wh, sku="SKU-1", quantity=D("1"), location=loc, actor=user)


@skipUnlessDBFeature("has_select_for_update")
class StockRaceTests(CommittingTestCase):
    """Rutas con bloqueos frente a una salida del mismo stock: gana una, la otra se rechaza y nada queda negativo."""

    def setUp(self):
        self.user = make_user()
        self.org = make_organization()
        self.wh = make_warehouse("WH1", self.org)
        self.a1 = make_location(self.wh, "WH1-A-01")
        self.a2 = make_location(self.wh, "WH1-A-02")
        product = make_product(organization=self.org)
        # 10 en mano y 2 reservadas: quedan 8 disponibles, así que dos bajas de 6 no caben a la vez.
        self.item = StockItem.objects.create(location=self.a1, product=product, on_hand=D("10"), reserved=D("2"))

    def exit(self, quantity="6"):
        return lambda: StockSvc().register_exit(warehouse=self.wh, sku="SKU-1", quantity=D(quantity), actor=self.user)

    def assert_one_winner(self, results):
        failures = [r for r in results if isinstance(r, Exception)]
        self.assertEqual(len(failures), 1, results)
        # InsufficientStock es un DomainError: cualquier otro tipo (interbloqueo, IntegrityError) falla aquí.
        self.assertIsInstance(failures[0], DomainError)
        self.item.refresh_from_db()
        self.assertEqual((self.item.on_hand, self.item.reserved), (D("4"), D("2")))

    def test_approving_a_negative_adjustment_against_an_exit(self):
        adjustment = StockAdjustment.objects.create(
            stock_item=self.item, delta=D("-6"), reason=AdjustmentReason.DAMAGE, justification="Broken",
            proposed_by=self.user,
        )
        results = run_race(lambda: AdjustmentSvc().approve(adjustment, self.user, self.org), self.exit())
        self.assert_one_winner(results)

    def test_approving_a_count_with_a_shortfall_against_an_exit(self):
        count = CountSvc().start(warehouse=self.wh, code="C-1", actor=self.user, zone=self.a1.zone)
        line = count.lines.get()
        CountSvc().submit(count, {str(line.uuid): D("4")}, self.user)
        self.assertEqual(CycleCount.objects.get().status, CountStatus.PENDING_APPROVAL)
        results = run_race(lambda: CountSvc().approve(count, self.user), self.exit())
        self.assert_one_winner(results)

    def test_relocating_against_an_exit_of_the_same_row(self):
        def relocate():
            return StockSvc().relocate(stock_item_id=self.item.pk, to_location=self.a2, quantity=D("6"), actor=self.user)

        results = run_race(relocate, self.exit())
        # Pueden ganar las dos (la salida tira de la fila nueva), pero nunca perder las dos.
        self.assertTrue(any(not isinstance(r, Exception) for r in results), results)
        for result in results:
            if isinstance(result, Exception):
                self.assertIsInstance(result, DomainError)
        rows = list(StockItem.objects.all())
        self.assertTrue(all(0 <= r.reserved <= r.on_hand for r in rows), rows)
        exited = D("0") if isinstance(results[1], Exception) else D("6")
        self.assertEqual(sum(r.on_hand for r in rows), D("10") - exited)


class AdjustAndStatusTests(TestCase):
    def setUp(self):
        self.svc = StockSvc(EventBus())
        self.user = make_user()
        self.wh = make_warehouse()
        self.loc = make_location(self.wh, "WH1-A-01")
        self.product = make_product()
        self.svc.register_entry(
            warehouse=self.wh, sku="SKU-1", quantity=D("10"), location=self.loc, actor=self.user
        )
        self.item = StockItem.objects.get()

    def test_adjust_up_records_an_adjustment_into_the_location_with_its_justification(self):
        movement = self.svc.adjust(self.item, D("3"), self.user, "Found a box")
        self.item.refresh_from_db()
        self.assertEqual(self.item.on_hand, D("13"))
        self.assertEqual((movement.movement_type, movement.to_location, movement.from_location),
                         (MovementType.ADJUSTMENT, self.loc, None))
        self.assertEqual((movement.quantity, movement.justification), (D("3"), "Found a box"))

    def test_adjust_down_leaves_from_location_and_cannot_touch_reserved_units(self):
        self.item.reserve(D("4"))
        self.item.save()
        movement = self.svc.adjust(self.item, D("-6"), self.user, "Damaged")
        self.assertEqual((movement.from_location, movement.to_location, movement.quantity), (self.loc, None, D("6")))
        with self.assertRaises(DomainError):
            self.svc.adjust(self.item, D("-1"), self.user, "Too much")
        self.item.refresh_from_db()
        self.assertEqual(self.item.on_hand, D("4"))

    def test_adjust_by_zero_is_refused(self):
        with self.assertRaises(DomainError):
            self.svc.adjust(self.item, D("0"), self.user, "Nothing")

    def test_unblock_clears_the_block(self):
        self.svc.block_location(location=self.loc, reason="Rack", actor=self.user)
        self.svc.unblock_location(location=self.loc, actor=self.user)
        self.loc.refresh_from_db()
        self.assertFalse(self.loc.is_blocked)
        self.assertEqual(self.loc.block_reason, "")

    def test_set_item_status_holds_the_stock_back(self):
        self.svc.set_item_status(self.item, StockStatus.QC_HOLD, self.user)
        self.item.refresh_from_db()
        self.assertEqual((self.item.status, self.item.available), (StockStatus.QC_HOLD, D("0")))
