"""?since en los listados: los abiertos siempre y los cerrados desde la fecha (common.api.RecentMixin)."""
from datetime import timedelta
from decimal import Decimal

from django.utils import timezone
from rest_framework.test import APITestCase

from common.testing import make_location, make_member, make_organization, make_product, make_user, make_warehouse
from inventory.models import CountStatus, CycleCount, MovementType, StockMovement
from orders.models import Order, OrderLine, OrderStatus
from organizations.models import OrgRole
from receiving.models import Reception, ReceptionStatus
from transfers.models import Transfer, TransferStatus


class RecentListTests(APITestCase):
    def setUp(self):
        self.org = make_organization("Acme")
        self.wh = make_warehouse("W1", self.org)
        self.wh2 = make_warehouse("W2", self.org)
        self.product = make_product("SKU-1", self.org)
        self.loc = make_location(self.wh, "W1-A-01")
        self.user = make_user("adm")
        make_member(self.user, self.org, OrgRole.ADMINISTRATOR)
        self.client.force_login(self.user)
        self.client.credentials(HTTP_X_ORGANIZATION=str(self.org.uuid))
        self.now = timezone.now()
        self.old = self.now - timedelta(days=120)
        self.since = (self.now - timedelta(days=90)).isoformat()

    def codes(self, path, field="code"):
        response = self.client.get(path, {"since": self.since, "limit": 200})
        self.assertEqual(response.status_code, 200, response.content)
        return sorted(row[field] for row in response.json()["results"])

    def order(self, code, status, created_at, shipped_at=None):
        order = Order.objects.create(warehouse=self.wh, code=code, status=status, cutoff_at=self.now,
                                     destination_address="Calle 1", created_at=created_at, shipped_at=shipped_at)
        OrderLine.objects.create(order=order, product=self.product, quantity=Decimal("1"))
        return order

    def test_orders_and_their_lines_keep_the_open_ones_and_the_recent_closed_ones(self):
        self.order("OLD-OPEN", OrderStatus.PENDING, self.old)
        self.order("OLD-SHIPPED", OrderStatus.SHIPPED, self.old, shipped_at=self.old)
        self.order("NEW-SHIPPED", OrderStatus.SHIPPED, self.now)
        # Creado hace 120 días y expedido hoy: lo cerrado hace poco también cuenta.
        self.order("OLD-SHIPPED-TODAY", OrderStatus.SHIPPED, self.old, shipped_at=self.now)
        self.assertEqual(self.codes("/api/orders"), ["NEW-SHIPPED", "OLD-OPEN", "OLD-SHIPPED-TODAY"])
        self.assertEqual(self.client.get("/api/order-lines", {"since": self.since}).json()["count"], 3)
        # Sin ?since, todo, como antes.
        self.assertEqual(self.client.get("/api/orders").json()["count"], 4)

    def test_receptions_transfers_and_counts(self):
        for code, status, when, received in [("OLD-EXP", ReceptionStatus.EXPECTED, self.old, None),
                                             ("OLD-REC", ReceptionStatus.RECEIVED, self.old, self.old),
                                             ("OLD-REC-TODAY", ReceptionStatus.RECEIVED, self.old, self.now),
                                             ("NEW-REC", ReceptionStatus.RECEIVED, self.now, self.now)]:
            Reception.objects.create(warehouse=self.wh, code=code, status=status, expected_at=when, received_at=received)
        self.assertEqual(self.codes("/api/receptions"), ["NEW-REC", "OLD-EXP", "OLD-REC-TODAY"])
        for code, status, when in [("OLD-DRAFT", TransferStatus.DRAFT, self.old),
                                   ("OLD-DONE", TransferStatus.RECEIVED, self.old)]:
            Transfer.objects.create(organization=self.org, code=code, status=status, created_at=when,
                                    source_warehouse=self.wh, target_warehouse=self.wh2)
        self.assertEqual(self.codes("/api/transfers"), ["OLD-DRAFT"])
        for code, status in [("OLD-OPEN", CountStatus.OPEN), ("OLD-APPROVED", CountStatus.APPROVED)]:
            CycleCount.objects.create(warehouse=self.wh, code=code, status=status, created_at=self.old, aisle="A")
        self.assertEqual(self.codes("/api/cycle-counts"), ["OLD-OPEN"])

    def test_movements_since_the_date(self):
        for reference, when in [("old", self.old), ("new", self.now)]:
            StockMovement.objects.create(warehouse=self.wh, movement_type=MovementType.ENTRY, product=self.product,
                                         to_location=self.loc, quantity=Decimal("1"), occurred_at=when, reference=reference,
                                         actor=self.user)
        self.assertEqual(self.codes("/api/stock-movements", "reference"), ["new"])

    def test_a_bad_date_is_400_and_the_detail_ignores_it(self):
        response = self.client.get("/api/orders", {"since": "ayer"})
        self.assertEqual(response.status_code, 400)
        self.assertIn("since", response.json())
        order = self.order("OLD-SHIPPED", OrderStatus.SHIPPED, self.old)
        self.assertEqual(self.client.get(f"/api/orders/{order.uuid}", {"since": self.since}).status_code, 200)
