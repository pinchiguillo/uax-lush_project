"""Comprueba que la propia base de datos rechaza los estados que el código nunca debería crear.

Cada test escribe directamente en los modelos y espera un IntegrityError, así que las reglas
se cumplen aunque un servicio, un script o una migración posteriores se olviden de comprobarlas.
"""
from decimal import Decimal

from django.db import IntegrityError, connection, transaction
from django.test import TestCase
from django.utils import timezone

from alerts.models import Alert
from audit.models import AuditLog
from catalog.models import Product
from common.append_only import AppendOnlyError
from common.testing import make_location, make_lot, make_product, make_user, make_warehouse
from inventory.models import MovementType, StockItem, StockMovement, StockPolicy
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

    def _movement(self, movement_type, source=None, target=None):
        return StockMovement.objects.create(
            warehouse=self.wh, movement_type=movement_type, product=self.product, quantity=D("1"),
            actor=self.user, from_location=source, to_location=target,
        )

    def test_movement_shape_must_match_its_type(self):
        other = make_location(self.wh, "WH1-A-02")
        allowed = {
            MovementType.ENTRY: (None, self.loc),
            MovementType.TRANSFER_IN: (None, self.loc),
            MovementType.EXIT: (self.loc, None),
            MovementType.TRANSFER_OUT: (self.loc, None),
            MovementType.RELOCATION: (self.loc, other),
            MovementType.ADJUSTMENT: (None, self.loc),
            MovementType.COUNT_CORRECTION: (self.loc, None),
        }
        for movement_type, (source, target) in allowed.items():
            with self.subTest(allowed=movement_type):
                self._movement(movement_type, source, target)

    def test_movement_with_a_wrong_shape_is_refused(self):
        other = make_location(self.wh, "WH1-A-02")
        wrong = [
            (MovementType.ENTRY, self.loc, None),
            (MovementType.EXIT, None, self.loc),
            (MovementType.TRANSFER_IN, self.loc, None),
            (MovementType.TRANSFER_OUT, None, self.loc),
            (MovementType.RELOCATION, self.loc, self.loc),
            (MovementType.RELOCATION, self.loc, None),
            (MovementType.ADJUSTMENT, None, None),
            (MovementType.ADJUSTMENT, self.loc, other),
            (MovementType.COUNT_CORRECTION, None, None),
            ("FOO", None, self.loc),
        ]
        for movement_type, source, target in wrong:
            with self.subTest(refused=movement_type), self.assertRaises(IntegrityError), transaction.atomic():
                self._movement(movement_type, source, target)

    def test_movements_cannot_be_changed_with_sql_on_postgresql(self):
        if connection.vendor != "postgresql":
            self.skipTest("The append only trigger is created only on PostgreSQL")
        self._movement(MovementType.ENTRY, None, self.loc)
        # SQL directo, para que no intervengan las comprobaciones de código del modelo.
        with self.assertRaisesMessage(Exception, "append only"), transaction.atomic():
            connection.cursor().execute("UPDATE inventory_stockmovement SET quantity = 99")
        with self.assertRaisesMessage(Exception, "append only"), transaction.atomic():
            connection.cursor().execute("DELETE FROM inventory_stockmovement")
        # PostgreSQL rechaza TRUNCATE si hay comprobaciones de claves foráneas pendientes en la transacción.
        connection.cursor().execute("SET CONSTRAINTS ALL IMMEDIATE")
        with self.assertRaisesMessage(Exception, "append only"), transaction.atomic():
            connection.cursor().execute("TRUNCATE inventory_stockmovement, inventory_stockadjustment")

    # Catálogo y estructura del almacén
    def test_ean_must_be_digits(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_product("SKU-2", ean="ABC")

    def test_a_sku_is_unique_ignoring_case(self):
        make_product("ab-1")
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_product("AB-1")
        self.assertTrue(Product.objects.get(sku="ab-1").matches_sku(" AB-1 "))

    def test_a_lot_code_is_unique_per_product(self):
        make_lot(self.product, "L1")
        make_lot(make_product("SKU-2"), "L1")  # el mismo código en otro producto sí se permite
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_lot(self.product, "L1")

    def test_a_block_needs_a_reason(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Location.objects.filter(pk=self.loc.pk).update(status="BLOCKED", block_reason="")

    # Pedidos
    def _order(self, code, **extra):
        return Order.objects.create(
            warehouse=self.wh, code=code, cutoff_at=timezone.now(), destination_address="Calle Mayor 1", **extra
        )

    def test_a_webhook_delivered_twice_creates_one_order(self):
        self._order("A1", channel="shopify", external_id="1001")
        with self.assertRaises(IntegrityError), transaction.atomic():
            self._order("A2", channel="shopify", external_id="1001")

    def test_the_same_external_id_can_exist_in_another_warehouse(self):
        # Único por almacén: uno de la organización revelaría ids de almacenes que no se ven.
        self._order("A1", channel="shopify", external_id="1001")
        Order.objects.create(
            warehouse=make_warehouse("WH2", self.wh.organization), code="A1", cutoff_at=timezone.now(),
            destination_address="Calle Mayor 1", channel="shopify", external_id="1001",
        )

    def test_a_location_code_is_unique_per_warehouse(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_location(self.wh, "WH1-A-01")
        other = make_location(make_warehouse("WH2", self.wh.organization), "WH1-A-01")
        self.assertEqual(other.warehouse, other.zone.warehouse)

    def test_manual_orders_do_not_need_an_external_id(self):
        self._order("M1")
        self._order("M2")

    def test_the_picked_quantity_cannot_exceed_the_ordered_quantity(self):
        order = self._order("A1")
        with self.assertRaises(IntegrityError), transaction.atomic():
            OrderLine.objects.create(order=order, product=self.product, quantity=D("2"), picked_qty=D("3"))

    # Alertas
    def test_an_alert_needs_a_warehouse(self):
        with self.assertRaises(IntegrityError), transaction.atomic():
            Alert.objects.create(warehouse=None, alert_type="BELOW_MIN", severity="WARNING", target_ref="SKU-1")

    def test_there_is_only_one_open_alert_per_target(self):
        data = dict(warehouse=self.wh, alert_type="BELOW_MIN", severity="WARNING", target_ref="SKU-1")
        first = Alert.objects.create(**data)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Alert.objects.create(**data)
        first.resolve()
        Alert.objects.create(**data)  # una vez resuelta, se permite una alerta nueva para el mismo objetivo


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

    def test_removing_the_end_of_the_chain_is_detected_or_refused(self):
        sql = "DELETE FROM audit_auditlog WHERE seq = 3"
        if connection.vendor == "postgresql":
            with self.assertRaisesMessage(Exception, "append only"), transaction.atomic():
                connection.cursor().execute(sql)
        else:
            connection.cursor().execute(sql)
            self.assertEqual(AuditLog.first_broken(), 3)

    def test_emptying_the_table_is_detected_or_refused(self):
        if connection.vendor == "postgresql":
            connection.cursor().execute("SET CONSTRAINTS ALL IMMEDIATE")
            with self.assertRaisesMessage(Exception, "append only"), transaction.atomic():
                connection.cursor().execute("TRUNCATE audit_auditlog")
        else:
            connection.cursor().execute("DELETE FROM audit_auditlog")
            self.assertEqual(AuditLog.first_broken(), 1)
