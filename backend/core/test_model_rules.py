"""Reglas que los modelos aplican en código, antes de que nada llegue a la base de datos."""
from decimal import Decimal

from django.test import SimpleTestCase, TestCase

from common.append_only import AppendOnlyError
from common.errors import DomainError
from common.testing import make_location, make_product, make_user, make_warehouse
from inventory.models import MovementType, StockItem, StockMovement

D = Decimal


class StockItemQuantityTests(SimpleTestCase):
    def setUp(self):
        self.item = StockItem(on_hand=D("10"), reserved=D("2"))

    def test_a_quantity_must_be_positive(self):
        for method in (self.item.increase, self.item.decrease, self.item.reserve, self.item.release):
            for quantity in (D("0"), D("-1")):
                with self.subTest(method=method.__name__, quantity=quantity), self.assertRaises(DomainError):
                    method(quantity)
        self.assertEqual((self.item.on_hand, self.item.reserved), (D("10"), D("2")))

    def test_a_positive_quantity_changes_the_stock(self):
        self.item.increase(D("5"))
        self.assertEqual(self.item.on_hand, D("15"))
        self.item.decrease(D("3"))
        self.assertEqual(self.item.on_hand, D("12"))


class StockMovementHistoryTests(TestCase):
    def setUp(self):
        wh = make_warehouse()
        self.movement = StockMovement.objects.create(
            warehouse=wh, movement_type=MovementType.ENTRY, product=make_product(), quantity=D("5"),
            actor=make_user(), to_location=make_location(wh, "WH1-A-01"),
        )

    def test_a_movement_cannot_be_changed_or_deleted_from_code(self):
        movement = StockMovement.objects.get(pk=self.movement.pk)
        movement.quantity = D("99")
        with self.assertRaises(AppendOnlyError):
            movement.save()
        with self.assertRaises(AppendOnlyError):
            movement.delete()
        with self.assertRaises(AppendOnlyError):
            StockMovement.objects.all().update(quantity=D("99"))
        with self.assertRaises(AppendOnlyError):
            StockMovement.objects.all().delete()
        self.assertEqual(StockMovement.objects.get(pk=self.movement.pk).quantity, D("5"))
