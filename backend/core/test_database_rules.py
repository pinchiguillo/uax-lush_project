"""Checks that the database itself refuses the states that the code should never create.

Every test writes straight to the models and expects an IntegrityError, so the rules hold even
if a later service, script or migration forgets to check them.
"""
from decimal import Decimal

from django.db import IntegrityError, connection, transaction
from django.test import TestCase
from django.utils import timezone

from alerts.models import Alert
from audit.models import AppendOnlyError, AuditLog
from common.testing import make_location, make_lot, make_product, make_user, make_warehouse
from inventory.models import StockItem, StockMovement, StockPolicy
from orders.models import Order, OrderLine
from warehouses.models import Location

D = Decimal


class DatabaseRuleTests(TestCase):
    def setUp(self):
        self.user = make_user()
        self.wh = make_warehouse()
        self.loc = make_location(self.wh, "WH1-A-01")
        self.product = make_product()

    def test_every_row_has_an_integer_id_and_its_own_uuid(self):
        other = make_product("SKU-2")
        self.assertIsInstance(self.product.pk, int)
        self.assertNotEqual(self.product.uuid, other.uuid)

    # Stock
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

    def test_one_row_per_location_product_and_lot(self):
        lot = make_lot(self.product, "L1")
        StockItem.objects.create(location=self.loc, product=self.product, lot=lot)
        with self.assertRaises(IntegrityError), transaction.atomic():
            StockItem.objects.create(location=self.loc, product=self.product, lot=lot)

    def test_max_cannot_be_below_min(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            StockPolicy.objects.create(product=self.product, warehouse=self.wh, min_qty=D("5"), max_qty=D("2"))

    def test_movement_shape_must_match_its_type(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            StockMovement.objects.create(
                warehouse=self.wh, movement_type="EXIT", product=self.product, quantity=D("1"),
                actor=self.user, from_location=self.loc, to_location=self.loc,
            )

    def test_movements_cannot_be_updated_on_postgresql(self):
        if connection.vendor != "postgresql":
            self.skipTest("The append only trigger is created only on PostgreSQL")
        movement = StockMovement.objects.create(
            warehouse=self.wh, movement_type="ENTRY", product=self.product, quantity=D("1"),
            actor=self.user, to_location=self.loc,
        )
        with self.assertRaisesMessage(Exception, "append only"), transaction.atomic():
            StockMovement.objects.filter(pk=movement.pk).update(quantity=D("99"))

    # Catalogue and layout
    def test_ean_must_be_digits(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_product("SKU-2", ean="ABC")

    def test_a_lot_code_is_unique_per_product(self):
        make_lot(self.product, "L1")
        make_lot(make_product("SKU-2"), "L1")  # the same code for another product is allowed
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_lot(self.product, "L1")

    def test_a_block_needs_a_reason(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Location.objects.filter(pk=self.loc.pk).update(status="BLOCKED", block_reason="")

    # Orders
    def _order(self, code, **extra):
        return Order.objects.create(
            warehouse=self.wh, code=code, cutoff_at=timezone.now(), destination_address="Calle Mayor 1", **extra
        )

    def test_a_webhook_delivered_twice_creates_one_order(self):
        self._order("A1", channel="shopify", external_id="1001")
        with self.assertRaises(IntegrityError), transaction.atomic():
            self._order("A2", channel="shopify", external_id="1001")

    def test_manual_orders_do_not_need_an_external_id(self):
        self._order("M1")
        self._order("M2")

    def test_the_picked_quantity_cannot_exceed_the_ordered_quantity(self):
        order = self._order("A1")
        with self.assertRaises(IntegrityError), transaction.atomic():
            OrderLine.objects.create(order=order, product=self.product, quantity=D("2"), picked_qty=D("3"))

    # Alerts
    def test_there_is_only_one_open_alert_per_target(self):
        data = dict(warehouse=self.wh, alert_type="BELOW_MIN", severity="WARNING", target_ref="SKU-1")
        first = Alert.objects.create(**data)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Alert.objects.create(**data)
        first.resolve()
        Alert.objects.create(**data)  # once resolved, a new alert for the same target is allowed


class AuditLogTests(TestCase):
    def setUp(self):
        for n in range(3):
            AuditLog.append(action="test", target_ref=f"item:{n}")

    def test_entries_form_a_chain(self):
        entries = list(AuditLog.objects.order_by("seq"))
        self.assertEqual([e.seq for e in entries], [1, 2, 3])
        self.assertEqual(entries[1].prev_hash, entries[0].hash)
        self.assertIsNone(AuditLog.first_broken())

    def test_existing_entries_cannot_be_changed_or_deleted_from_code(self):
        entry = AuditLog.objects.first()
        entry.action = "changed"
        with self.assertRaises(AppendOnlyError):
            entry.save()
        with self.assertRaises(AppendOnlyError):
            entry.delete()
        with self.assertRaises(AppendOnlyError):
            AuditLog.objects.all().update(action="x")
        with self.assertRaises(AppendOnlyError):
            AuditLog.objects.all().delete()

    def test_tampering_with_the_database_is_detected_or_refused(self):
        sql = "UPDATE audit_auditlog SET action = 'forged' WHERE seq = 1"
        if connection.vendor == "postgresql":
            with self.assertRaisesMessage(Exception, "append only"), transaction.atomic():
                connection.cursor().execute(sql)
        else:
            connection.cursor().execute(sql)
            self.assertEqual(AuditLog.first_broken(), 1)
