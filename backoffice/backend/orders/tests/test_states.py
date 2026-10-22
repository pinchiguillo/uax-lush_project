from datetime import timedelta
from decimal import Decimal

from django.db import IntegrityError, transaction
from django.test import TestCase
from django.utils import timezone

from common.events import EventBus
from common.testing import make_location, make_product, make_user, make_warehouse
from inventory.models import MovementType, StockItem, StockMovement
from inventory.services import InsufficientStock, StockSvc
from orders.events import OrderStatusChanged
from orders.models import Order, OrderLine, OrderStatus
from orders.services import OrderService
from orders.states import STATES, InvalidTransition

D = Decimal


class OrderLifeCycleTests(TestCase):
    def setUp(self):
        self.events = []
        self.bus = EventBus()
        self.bus.subscribe(OrderStatusChanged, self.events.append)
        stock = StockSvc(self.bus)
        self.service = OrderService(stock, self.bus)
        self.user = make_user()
        self.wh = make_warehouse()
        self.loc = make_location(self.wh, "WH1-A-01")
        self.product = make_product()
        stock.register_entry(warehouse=self.wh, sku="SKU-1", quantity=D("10"), location=self.loc, actor=self.user)
        self.order = Order.objects.create(
            warehouse=self.wh, code="ORD-1", cutoff_at=timezone.now() + timedelta(hours=4),
            destination_address="Calle Mayor 1, Madrid",
        )
        self.line = OrderLine.objects.create(order=self.order, product=self.product, quantity=D("4"))

    def status(self):
        return Order.objects.get(pk=self.order.pk).status

    def test_happy_path_from_pending_to_shipped(self):
        self.service.start_picking(self.order.pk, self.user)
        item = StockItem.objects.get(location=self.loc)
        self.assertEqual((self.status(), item.on_hand, item.reserved), (OrderStatus.PICKING, D("10"), D("4")))

        self.service.confirm_picking(self.order.pk, {self.line.pk: D("4")}, self.user)
        self.assertEqual(self.status(), OrderStatus.PACKED)

        shipped = self.service.ship(self.order.pk, "TRACK-123", self.user)
        item.refresh_from_db()
        self.assertEqual((shipped.status, shipped.tracking_reference), (OrderStatus.SHIPPED, "TRACK-123"))
        self.assertEqual((item.on_hand, item.reserved), (D("6"), D("0")))
        self.assertEqual(StockMovement.objects.filter(movement_type=MovementType.EXIT, reference="ORD-1").count(), 1)
        self.assertEqual([(e.old_status, e.new_status) for e in self.events],
                         [("PENDING", "PICKING"), ("PICKING", "PACKED"), ("PACKED", "SHIPPED")])

    def test_actions_that_the_status_does_not_allow_are_refused(self):
        with self.assertRaises(InvalidTransition):
            self.service.ship(self.order.pk, "X", self.user)
        with self.assertRaises(InvalidTransition):
            self.service.confirm_picking(self.order.pk, {}, self.user)
        self.assertEqual(self.status(), OrderStatus.PENDING)
        self.assertEqual(self.events, [])

    def test_a_shipped_order_accepts_no_more_actions(self):
        self.service.start_picking(self.order.pk, self.user)
        self.service.confirm_picking(self.order.pk, {self.line.pk: D("4")}, self.user)
        self.service.ship(self.order.pk, "T", self.user)
        for call in (lambda: self.service.cancel(self.order.pk, self.user),
                     lambda: self.service.start_picking(self.order.pk, self.user)):
            with self.assertRaises(InvalidTransition):
                call()

    def test_partial_picking_keeps_the_order_in_picking(self):
        self.service.start_picking(self.order.pk, self.user)
        self.service.confirm_picking(self.order.pk, {self.line.pk: D("3")}, self.user)
        self.assertEqual(self.status(), OrderStatus.PICKING)

    def test_cancelling_while_picking_releases_the_reservation(self):
        self.service.start_picking(self.order.pk, self.user)
        self.service.cancel(self.order.pk, self.user)
        item = StockItem.objects.get(location=self.loc)
        self.assertEqual((self.status(), item.reserved), (OrderStatus.CANCELLED, D("0")))

    def test_without_stock_the_order_stays_pending_and_reserves_nothing(self):
        OrderLine.objects.create(order=self.order, product=make_product("SKU-2"), quantity=D("1"))
        with self.assertRaises(InsufficientStock):
            self.service.start_picking(self.order.pk, self.user)
        self.assertEqual(self.status(), OrderStatus.PENDING)
        self.assertEqual(StockItem.objects.get(location=self.loc).reserved, D("0"))

    def test_each_state_reports_the_actions_it_allows(self):
        allowed = {
            OrderStatus.PENDING: {"start_picking", "cancel"},
            OrderStatus.PICKING: {"confirm_picking", "cancel"},
            OrderStatus.PACKED: {"ship", "cancel"},
            OrderStatus.SHIPPED: set(),
            OrderStatus.CANCELLED: set(),
        }
        actions = ("start_picking", "confirm_picking", "ship", "cancel")
        for status, expected in allowed.items():
            self.assertEqual({a for a in actions if STATES[status].can(a)}, expected, status)

    def test_there_is_a_state_object_for_every_status(self):
        self.assertEqual(set(STATES), set(OrderStatus))

    def test_late_orders(self):
        now = timezone.now()
        self.assertFalse(self.order.is_late(now))
        self.assertTrue(self.order.is_late(now + timedelta(hours=5)))

    def test_the_same_external_order_cannot_be_created_twice(self):
        kwargs = dict(warehouse=self.wh, cutoff_at=timezone.now(), destination_address="x",
                      channel="shopify", external_id="1001")
        Order.objects.create(code="ORD-2", **kwargs)
        with self.assertRaises(IntegrityError), transaction.atomic():
            Order.objects.create(code="ORD-3", **kwargs)
