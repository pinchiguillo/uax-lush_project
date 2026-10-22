from decimal import Decimal

from django.test import TestCase

from alerts.models import Alert, AlertType
from common.testing import make_location, make_product, make_user, make_warehouse
from inventory.models import StockPolicy
from inventory.services import StockSvc

D = Decimal


class StockAlertTests(TestCase):
    def setUp(self):
        self.user = make_user()
        self.wh = make_warehouse()
        self.loc = make_location(self.wh, "WH1-A-01")
        self.product = make_product()
        StockPolicy.objects.create(product=self.product, warehouse=self.wh, min_qty=D("5"), max_qty=D("50"))
        self.svc = StockSvc()

    def enter(self, quantity):
        self.svc.register_entry(warehouse=self.wh, sku="SKU-1", quantity=D(quantity), location=self.loc, actor=self.user)

    def exit(self, quantity):
        self.svc.register_exit(warehouse=self.wh, sku="SKU-1", quantity=D(quantity), actor=self.user)

    def open_types(self):
        return set(Alert.objects.filter(resolved_at__isnull=True).values_list("alert_type", flat=True))

    def test_below_minimum_then_out_of_stock_then_recovered(self):
        self.enter("20")
        self.assertEqual(self.open_types(), set())
        self.exit("17")
        self.assertEqual(self.open_types(), {AlertType.BELOW_MIN})
        self.exit("3")
        self.assertEqual(self.open_types(), {AlertType.OUT_OF_STOCK})
        self.enter("30")
        self.assertEqual(self.open_types(), set())
        self.assertEqual(Alert.objects.count(), 2)

    def test_there_is_only_one_open_alert_per_target(self):
        self.enter("20")
        self.exit("16")
        self.exit("1")
        self.assertEqual(Alert.objects.filter(alert_type=AlertType.BELOW_MIN).count(), 1)
