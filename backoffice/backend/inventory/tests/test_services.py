from datetime import date
from decimal import Decimal

from django.db import IntegrityError, connection, transaction
from django.test import TestCase, TransactionTestCase, skipUnlessDBFeature

from common.errors import DomainError
from common.events import EventBus
from common.testing import make_location, make_lot, make_product, make_user, make_warehouse
from inventory.events import StockMovementRecorded
from inventory.models import MovementType, StockItem, StockMovement
from inventory.services import InsufficientStock, LocationBlocked, StockSvc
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


class DatabaseRuleTests(TestCase):
    """The database refuses states that the code should never create."""

    def setUp(self):
        self.user = make_user()
        self.wh = make_warehouse()
        self.loc = make_location(self.wh, "WH1-A-01")
        self.product = make_product()

    def test_reserved_cannot_exceed_on_hand(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            StockItem.objects.create(location=self.loc, product=self.product, on_hand=D("1"), reserved=D("2"))

    def test_on_hand_cannot_be_negative(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            StockItem.objects.create(location=self.loc, product=self.product, on_hand=D("-1"))

    def test_one_row_per_location_and_product_without_lot(self):
        StockItem.objects.create(location=self.loc, product=self.product)
        with self.assertRaises(IntegrityError), transaction.atomic():
            StockItem.objects.create(location=self.loc, product=self.product)

    def test_movement_shape_must_match_its_type(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            StockMovement.objects.create(
                warehouse=self.wh, movement_type="EXIT", product=self.product, quantity=D("1"),
                actor=self.user, from_location=self.loc, to_location=self.loc,
            )

    def test_a_block_needs_a_reason(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Location.objects.filter(pk=self.loc.pk).update(status="BLOCKED", block_reason="")

    def test_ean_must_be_digits(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_product("SKU-2", ean="ABC")

    def test_movements_cannot_be_updated_on_postgresql(self):
        if connection.vendor != "postgresql":
            self.skipTest("The append only trigger is created only on PostgreSQL")
        movement = StockMovement.objects.create(
            warehouse=self.wh, movement_type="ENTRY", product=self.product, quantity=D("1"),
            actor=self.user, to_location=self.loc,
        )
        with self.assertRaisesMessage(Exception, "append only"), transaction.atomic():
            StockMovement.objects.filter(pk=movement.pk).update(quantity=D("99"))


@skipUnlessDBFeature("has_select_for_update")
class ConcurrencyTests(TransactionTestCase):
    """Two buyers take the last units at the same time. Only one can win."""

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
