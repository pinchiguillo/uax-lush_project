"""Pedidos: ola de picking, picking, empaquetado, envío, cancelación y edición solo en PENDING."""
from decimal import Decimal
from uuid import uuid4

from django.db import connection
from django.test import skipUnlessDBFeature
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from audit.models import AuditLog
from common.errors import DomainError
from common.testing import (
    CommittingTestCase, audit_writes, make_location, make_member, make_organization, make_product, make_user,
    make_warehouse, run_race,
)
from inventory.models import MovementType, StockItem, StockMovement
from orders.api import MAX_WAVE_ORDERS
from orders.models import Order, OrderLine, OrderStatus
from orders.services import OrderService
from organizations.models import OrgRole
from warehouses.models import Dock, DockDirection

D = Decimal


class OrderCase(APITestCase):
    def setUp(self):
        self.org = make_organization("Acme")
        self.wh = make_warehouse("WH", self.org)
        self.loc = make_location(self.wh, "WH-A-01")
        self.product = make_product("SKU-1", self.org)
        self.item = StockItem.objects.create(location=self.loc, product=self.product, on_hand=D("10"))
        self.operator = make_user("op")
        make_member(self.operator, self.org, OrgRole.OPERATOR, {self.wh: OrgRole.OPERATOR})
        self.viewer = make_user("view")
        make_member(self.viewer, self.org, OrgRole.VIEWER, {self.wh: OrgRole.VIEWER})
        self.login(self.operator)

    def login(self, user):
        self.client.force_login(user)
        self.client.credentials(HTTP_X_ORGANIZATION=str(self.org.uuid))

    def order(self, code="O-1", qty="4"):
        order = Order.objects.create(
            warehouse=self.wh, code=code, cutoff_at="2026-12-01T10:00:00Z", destination_address="Street 1"
        )
        OrderLine.objects.create(order=order, product=self.product, quantity=D(qty))
        return order

    def wave(self, *orders, user=None):
        if user:
            self.login(user)
        return self.client.post("/api/orders/picking-waves", {
            "warehouse": str(self.wh.uuid), "orders": [str(o.uuid) for o in orders],
        }, format="json")

    def act(self, order, name, body=None):
        return self.client.post(f"/api/orders/{order.uuid}/{name}", body, format="json")

    def pick(self, order, qty=None):
        line = order.lines.get()
        return self.act(order, "picking", {"lines": {str(line.uuid): str(qty if qty is not None else line.quantity)}})

    def stock(self):
        self.item.refresh_from_db()
        return self.item.on_hand, self.item.reserved


class LifecycleTests(OrderCase):
    def test_wave_reserves_and_ship_consumes(self):
        order = self.order()
        response = self.wave(order)
        self.assertEqual(response.status_code, 200, response.content)
        order.refresh_from_db()
        self.assertEqual(order.status, OrderStatus.PICKING)
        self.assertEqual(order.lines.get().reserved_item, self.item)
        self.assertEqual(self.stock(), (D("10"), D("4")))
        self.assertEqual(self.pick(order).status_code, 200)
        self.assertEqual(self.act(order, "pack").status_code, 200)
        self.assertTrue(order.lines.get().packed)
        self.assertEqual(self.act(order, "ship", {"tracking_reference": "TRK-1"}).status_code, 200)
        order.refresh_from_db()
        self.assertEqual((order.status, order.tracking_reference), (OrderStatus.SHIPPED, "TRK-1"))
        self.assertEqual(self.stock(), (D("6"), D("0")))
        movement = StockMovement.objects.get()
        self.assertEqual((movement.movement_type, movement.reference), (MovementType.EXIT, "O-1"))
        for action in ("order.wave", "order.picking", "order.pack", "order.ship"):
            entry = AuditLog.objects.get(action=action)
            self.assertEqual((entry.target_ref, entry.warehouse), (str(order.uuid), self.wh), action)

    def test_wave_audits_every_order_with_one_pass_over_the_audit_head(self):
        # F5/F20: una entrada por pedido, pero un solo bloqueo de la cabeza global para toda la ola.
        orders = [self.order(f"O-{n}", "2") for n in range(3)]
        with CaptureQueriesContext(connection) as queries:
            response = self.wave(*orders)
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(audit_writes(queries), (1, 1))
        entries = AuditLog.objects.filter(action="order.wave").order_by("seq")
        self.assertEqual([(e.target_ref, e.warehouse) for e in entries], [(str(o.uuid), self.wh) for o in orders])
        self.assertEqual(set(Order.objects.values_list("status", flat=True)), {OrderStatus.PICKING})
        self.assertIsNone(AuditLog.first_broken())

    def test_wave_has_a_cap_checked_before_reading_any_order(self):
        # F20/F24: el tope salta en la validación del cuerpo, antes de bloquear pedidos o stock.
        response = self.client.post("/api/orders/picking-waves", {
            "warehouse": str(self.wh.uuid), "orders": [str(uuid4()) for _ in range(MAX_WAVE_ORDERS + 1)],
        }, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("orders", response.json())

    def test_illegal_transition_is_400(self):
        order = self.order()
        for name, body in (("pack", None), ("ship", {"tracking_reference": "T"}), ("picking", {"lines": {}})):
            self.assertEqual(self.act(order, name, body).status_code, 400, name)
        self.wave(order)
        self.assertEqual(self.wave(order).status_code, 400)  # ya no está PENDING
        self.assertEqual(self.act(order, "ship", {"tracking_reference": "T"}).status_code, 400)
        self.pick(order)
        self.act(order, "pack")
        self.assertEqual(self.act(order, "pack").status_code, 400)
        self.assertEqual(self.act(order, "cancel").status_code, 400)  # PACKED no se cancela
        self.assertEqual(self.pick(order).status_code, 400)
        order.refresh_from_db()
        self.assertEqual(order.status, OrderStatus.PACKED)

    def test_pack_with_incomplete_line_is_400(self):
        order = self.order()
        self.wave(order)
        self.assertEqual(self.pick(order, "3").status_code, 200)
        self.assertEqual(self.act(order, "pack").status_code, 400)
        order.refresh_from_db()
        self.assertEqual(order.status, OrderStatus.PICKING)
        self.assertFalse(order.lines.get().packed)
        self.assertEqual(self.pick(order, "5").status_code, 400)  # más de lo pedido
        self.assertEqual(self.pick(order, "-1").status_code, 400)
        self.assertEqual(order.lines.get().picked_qty, D("3"))

    def test_wave_failure_rolls_back_every_order(self):
        first, second = self.order("O-1", "6"), self.order("O-2", "6")  # 12 > 10
        self.assertEqual(self.wave(first, second).status_code, 400)
        self.assertEqual(self.stock(), (D("10"), D("0")))
        self.assertEqual(set(Order.objects.values_list("status", flat=True)), {OrderStatus.PENDING})
        self.assertFalse(AuditLog.objects.filter(action="order.wave").exists())
        self.assertIsNone(first.lines.get().reserved_item)

    def test_wave_needs_pending_orders_of_the_warehouse(self):
        other = make_warehouse("OTH", self.org)
        foreign = Order.objects.create(
            warehouse=other, code="O-9", cutoff_at="2026-12-01T10:00:00Z", destination_address="x"
        )
        self.assertEqual(self.wave(self.order(), foreign).status_code, 400)
        self.assertEqual(self.stock(), (D("10"), D("0")))

    def test_wave_audits_one_entry_per_order(self):
        self.wave(self.order("O-1", "2"), self.order("O-2", "3"))
        self.assertEqual(AuditLog.objects.filter(action="order.wave").count(), 2)
        self.assertEqual(self.stock(), (D("10"), D("5")))

    def test_cancel_from_picking_releases_and_from_pending_is_ok(self):
        picking, pending = self.order("O-1"), self.order("O-2")
        self.wave(picking)
        self.assertEqual(self.act(picking, "cancel").status_code, 200)
        self.assertEqual(self.stock(), (D("10"), D("0")))
        self.assertEqual(self.act(pending, "cancel").status_code, 200)
        self.assertEqual(self.act(pending, "cancel").status_code, 400)
        self.assertEqual(AuditLog.objects.filter(action="order.cancel").count(), 2)

    def test_viewer_cannot_act(self):
        order = self.order()
        self.assertEqual(self.wave(order, user=self.viewer).status_code, 403)
        self.assertEqual(self.act(order, "cancel").status_code, 403)
        order.refresh_from_db()
        self.assertEqual(order.status, OrderStatus.PENDING)


class NewFieldsTests(OrderCase):
    def test_order_dock_must_be_outbound_of_its_warehouse(self):
        other = make_warehouse("WH2", self.org)
        docks = {
            "inbound": Dock.objects.create(warehouse=self.wh, code="D1", direction=DockDirection.INBOUND),
            "foreign": Dock.objects.create(warehouse=other, code="D2", direction=DockDirection.OUTBOUND),
            "ok": Dock.objects.create(warehouse=self.wh, code="D3", direction=DockDirection.OUTBOUND),
        }
        order = self.order()
        url = f"/api/orders/{order.uuid}"
        for name in ("inbound", "foreign"):
            response = self.client.patch(url, {"dock": str(docks[name].uuid)}, format="json")
            self.assertEqual(response.status_code, 400, name)
            self.assertIn("dock", response.json())
        body = {"dock": str(docks["ok"].uuid), "customer": "Ana", "carrier": "SEUR", "service": "24h", "notes": "n"}
        response = self.client.patch(url, body, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual(response.json()["dock"], str(docks["ok"].uuid))

    def test_ship_without_tracking_sets_shipped_at(self):
        order = self.order()
        self.wave(order)
        self.pick(order)
        self.act(order, "pack")
        response = self.act(order, "ship")
        self.assertEqual(response.status_code, 200, response.content)
        order.refresh_from_db()
        self.assertEqual((order.status, order.tracking_reference), (OrderStatus.SHIPPED, ""))
        self.assertIsNotNone(order.shipped_at)
        self.assertIsNotNone(response.json()["shipped_at"])


class EditOnlyWhilePendingTests(OrderCase):
    def test_non_pending_order_and_lines_are_immutable(self):
        order = self.order()
        self.wave(order)
        line = order.lines.get()
        url, line_url = f"/api/orders/{order.uuid}", f"/api/order-lines/{line.uuid}"
        self.assertEqual(self.client.patch(url, {"code": "X"}, format="json").status_code, 400)
        self.assertEqual(self.client.delete(url).status_code, 400)
        self.assertEqual(self.client.patch(line_url, {"quantity": "1"}, format="json").status_code, 400)
        self.assertEqual(self.client.delete(line_url).status_code, 400)
        other = make_product("SKU-2", self.org)
        created = self.client.post("/api/order-lines", {
            "order": str(order.uuid), "product": str(other.uuid), "quantity": "1"}, format="json")
        self.assertEqual(created.status_code, 400)
        order.refresh_from_db()
        line.refresh_from_db()
        self.assertEqual((order.code, line.quantity, order.lines.count()), ("O-1", D("4"), 1))

    def test_moving_a_line_into_a_non_pending_order_is_400(self):
        moving, picking = self.order("O-1"), self.order("O-2")
        picking_line = picking.lines.get()
        self.wave(picking)
        response = self.client.patch(
            f"/api/order-lines/{moving.lines.get().uuid}", {"order": str(picking.uuid)}, format="json"
        )
        self.assertEqual(response.status_code, 400)
        self.assertEqual(moving.lines.count(), 1)
        self.assertEqual(picking.lines.get(), picking_line)

    def test_pending_order_and_lines_stay_editable(self):
        order = self.order()
        other = make_product("SKU-2", self.org)
        self.assertEqual(self.client.patch(f"/api/orders/{order.uuid}", {"code": "X"}, format="json").status_code, 200)
        created = self.client.post("/api/order-lines", {
            "order": str(order.uuid), "product": str(other.uuid), "quantity": "1"}, format="json")
        self.assertEqual(created.status_code, 201, created.content)
        self.assertEqual(self.client.delete(f"/api/order-lines/{created.json()['uuid']}").status_code, 204)
        self.assertEqual(self.client.delete(f"/api/orders/{order.uuid}").status_code, 204)

    def test_order_edit_rechecks_status_on_the_locked_row(self):
        from unittest import mock

        from orders.api import OrderViewSet

        order = self.order()
        original = OrderViewSet.get_object

        def get_then_wave(view):
            obj = original(view)  # lo lee PENDING y, antes de escribir, otra petición lo pasa a PICKING
            Order.objects.filter(pk=obj.pk).update(status=OrderStatus.PICKING)
            return obj

        with mock.patch.object(OrderViewSet, "get_object", get_then_wave):
            self.assertEqual(self.client.patch(f"/api/orders/{order.uuid}", {"code": "X"}, format="json").status_code, 400)
            self.assertEqual(self.client.delete(f"/api/orders/{order.uuid}").status_code, 400)
        order.refresh_from_db()
        self.assertEqual((order.code, order.status), ("O-1", OrderStatus.PICKING))

    def test_line_edit_rechecks_the_current_parent_on_the_locked_row(self):
        from unittest import mock

        from orders.api import OrderLineViewSet

        pending, picking = self.order("O-1"), self.order("O-2")
        line = pending.lines.get()
        original = OrderLineViewSet.get_object

        def get_then_move_and_wave(view):
            obj = original(view)  # la lee en A (PENDING); antes de escribir la mueven a B y B pasa a PICKING
            picking.lines.all().delete()
            OrderLine.objects.filter(pk=obj.pk).update(order=picking)
            Order.objects.filter(pk=picking.pk).update(status=OrderStatus.PICKING)
            return obj

        url = f"/api/order-lines/{line.uuid}"
        with mock.patch.object(OrderLineViewSet, "get_object", get_then_move_and_wave):
            self.assertEqual(self.client.patch(url, {"quantity": "1"}, format="json").status_code, 400)
        line.refresh_from_db()
        self.assertEqual((line.order, line.quantity), (picking, D("4")))
        with mock.patch.object(OrderLineViewSet, "get_object", original):
            self.assertEqual(self.client.delete(url).status_code, 400)
        self.assertTrue(OrderLine.objects.filter(pk=line.pk).exists())


@skipUnlessDBFeature("has_select_for_update")
class OrderConcurrencyTests(CommittingTestCase):
    def test_cancel_against_a_picking_wave_leaves_no_orphan_reservation(self):
        # En cualquier orden acaba cancelado: si la ola gana, cancel libera su reserva; si gana cancel, la ola
        # ya no lo ve pendiente. Sin el bloqueo del pedido, la ola reservaría para un pedido ya cancelado.
        org = make_organization("Acme")
        wh = make_warehouse("WH", org)
        product = make_product("SKU-1", org)
        item = StockItem.objects.create(location=make_location(wh, "WH-A-01"), product=product, on_hand=D("10"))
        order = Order.objects.create(
            warehouse=wh, code="O-1", cutoff_at="2026-12-01T10:00:00Z", destination_address="Street 1",
        )
        line = OrderLine.objects.create(order=order, product=product, quantity=D("4"))
        user = make_user()
        results = run_race(lambda: OrderService().launch_picking_wave(wh, [order.uuid], user),
                           lambda: OrderService().cancel(order, user))
        for result in results:
            if isinstance(result, Exception):
                self.assertIsInstance(result, DomainError)
        self.assertNotIsInstance(results[1], Exception)
        order.refresh_from_db()
        item.refresh_from_db()
        line.refresh_from_db()
        self.assertEqual(order.status, OrderStatus.CANCELLED)
        self.assertEqual((item.on_hand, item.reserved), (D("10"), D("0")))
