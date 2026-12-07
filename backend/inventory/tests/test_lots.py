"""Retenciones de lote, FEFO, bloqueo y retirada de lotes."""
import threading
from datetime import date, timedelta
from decimal import Decimal

from django.db import connection
from django.test import skipUnlessDBFeature
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from audit.models import AuditLog
from common.errors import DomainError
from common.testing import (
    CommittingTestCase, audit_writes, make_location, make_lot, make_member, make_organization, make_product,
    make_user, make_warehouse,
)
from inventory.lots import LotSvc
from inventory.models import (
    AdjustmentReason, AdjustmentStatus, LotAssignment, MovementType, StockAdjustment, StockItem, StockStatus,
)
from orders.models import Order, OrderLine
from orders.services import OrderService
from organizations.models import OrgRole

D = Decimal
TODAY = date.today()


def stock(location, product, lot, qty):
    return StockItem.objects.create(location=location, product=product, lot=lot, on_hand=D(qty))


class LotCase(APITestCase):
    def setUp(self):
        self.org = make_organization("Acme")
        self.wh = make_warehouse("W1", self.org)
        self.loc = make_location(self.wh, "W1-A-01")
        self.loc2 = make_location(self.wh, "W1-A-02")
        self.product = make_product("SKU-1", self.org)
        self.soon = make_lot(self.product, "SOON", TODAY + timedelta(days=5))
        self.later = make_lot(self.product, "LATER", TODAY + timedelta(days=30))
        self.operator = make_user("op")
        make_member(self.operator, self.org, OrgRole.OPERATOR, {self.wh: OrgRole.OPERATOR})
        self.manager = make_user("mgr")
        make_member(self.manager, self.org, OrgRole.MANAGER, {self.wh: OrgRole.MANAGER})
        self.login(self.operator)

    def login(self, user):
        self.client.force_login(user)
        self.client.credentials(HTTP_X_ORGANIZATION=str(self.org.uuid))

    def post(self, path, **body):
        return self.client.post(f"/api/{path}", body, format="json")

    def lot_action(self, lot, name):
        return self.post(f"lots/{lot.uuid}/{name}", warehouse=str(self.wh.uuid))

    def audited(self, action):
        return AuditLog.objects.filter(action=action, organization=self.org, warehouse=self.wh)


class HoldTests(LotCase):
    def test_assign_reserves_available_and_creates_hold(self):
        item = stock(self.loc, self.product, self.soon, "10")
        item.reserve(D("3"))
        item.save()
        response = self.lot_action(self.soon, "assign")
        self.assertEqual(response.status_code, 201, response.content)
        item.refresh_from_db()
        self.assertEqual(item.reserved, D("10"))
        hold = LotAssignment.objects.get()
        self.assertEqual((hold.stock_item, hold.quantity, hold.assigned_by, hold.released_at),
                         (item, D("7"), self.operator, None))
        self.assertEqual(response.json()[0]["lot"], str(self.soon.uuid))
        self.assertEqual(self.audited("lot.assign").count(), 1)
        # Sin nada disponible que retener no hay retención nueva.
        self.assertEqual(self.lot_action(self.soon, "assign").status_code, 400)

    def test_fefo_picks_nearest_expiry_first(self):
        near = stock(self.loc, self.product, self.soon, "4")
        far = stock(self.loc, self.product, self.later, "6")
        undated = stock(self.loc, self.product, make_lot(self.product, "NONE"), "9")
        response = self.post("lots/fefo")
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual([h.stock_item for h in LotAssignment.objects.all()], [near])
        for item in (far, undated):
            item.refresh_from_db()
            self.assertEqual(item.reserved, 0)
        self.assertEqual(self.audited("lot.fefo").count(), 1)
        # La segunda vez el lote más próximo ya está retenido: pasa al siguiente.
        self.post("lots/fefo", warehouse=str(self.wh.uuid))
        self.assertEqual(LotAssignment.objects.filter(stock_item=far).count(), 1)

    def test_fefo_and_assign_audit_every_hold_with_one_pass_over_the_audit_head(self):
        # F5/F19: una entrada por retención, pero un solo bloqueo de la cabeza global para todas.
        for lot, request in ((self.soon, lambda: self.post("lots/fefo")),
                             (self.later, lambda: self.lot_action(self.later, "assign"))):
            stock(self.loc, self.product, lot, "4")
            stock(self.loc2, self.product, lot, "6")
            with CaptureQueriesContext(connection) as queries:
                response = request()
            self.assertEqual((response.status_code, len(response.json())), (201, 2), response.content)
            self.assertEqual(audit_writes(queries), (1, 1))
        self.assertEqual((self.audited("lot.fefo").count(), self.audited("lot.assign").count()), (2, 2))
        self.assertIsNone(AuditLog.first_broken())

    def test_expired_or_held_lot_is_skipped(self):
        expired = make_lot(self.product, "OLD", TODAY - timedelta(days=1))
        stock(self.loc, self.product, expired, "5")
        self.assertEqual(self.lot_action(expired, "assign").status_code, 400)
        self.assertEqual(self.post("lots/fefo").status_code, 400)
        item = stock(self.loc, self.product, self.soon, "5")
        self.assertEqual(self.lot_action(self.soon, "assign").status_code, 201)
        self.assertEqual(self.lot_action(self.soon, "assign").status_code, 400)
        self.assertEqual(LotAssignment.objects.filter(stock_item=item).count(), 1)

    def test_release_twice_is_400_and_releases_once(self):
        item = stock(self.loc, self.product, self.soon, "10")
        self.lot_action(self.soon, "assign")
        hold = LotAssignment.objects.get()
        first = self.post(f"lot-assignments/{hold.uuid}/release")
        self.assertEqual(first.status_code, 200, first.content)
        self.assertEqual(self.post(f"lot-assignments/{hold.uuid}/release").status_code, 400)
        item.refresh_from_db()
        self.assertEqual(item.reserved, 0)
        self.assertEqual(self.audited("lot.release").count(), 1)
        self.assertEqual(self.client.get("/api/lot-assignments").json()["count"], 1)

    def test_roles(self):
        stock(self.loc, self.product, self.soon, "10")
        viewer = make_user("view")
        make_member(viewer, self.org, OrgRole.VIEWER, {self.wh: OrgRole.VIEWER})
        self.login(viewer)
        self.assertEqual(self.lot_action(self.soon, "assign").status_code, 403)
        self.assertEqual(self.post("lots/fefo", warehouse=str(self.wh.uuid)).status_code, 403)
        self.login(self.operator)
        self.assertEqual(self.lot_action(self.soon, "withdraw").status_code, 403)
        self.assertFalse(LotAssignment.objects.exists())


class WaveTests(LotCase):
    def test_wave_releases_holds_of_its_products_before_reserving(self):
        item = stock(self.loc, self.product, self.soon, "10")
        self.lot_action(self.soon, "assign")
        order = Order.objects.create(
            warehouse=self.wh, code="O-1", cutoff_at="2026-12-01T10:00:00Z", destination_address="Street 1"
        )
        OrderLine.objects.create(order=order, product=self.product, quantity=D("4"))
        response = self.post("orders/picking-waves", warehouse=str(self.wh.uuid), orders=[str(order.uuid)])
        self.assertEqual(response.status_code, 200, response.content)
        item.refresh_from_db()
        self.assertEqual(item.reserved, D("4"))
        self.assertIsNotNone(LotAssignment.objects.get().released_at)


class BlockWithdrawTests(LotCase):
    def test_block_releases_and_blocks_stock(self):
        first = stock(self.loc, self.product, self.soon, "10")
        second = stock(self.loc2, self.product, self.soon, "5")
        other = stock(self.loc, self.product, self.later, "3")
        self.lot_action(self.soon, "assign")
        response = self.lot_action(self.soon, "block")
        self.assertEqual(response.status_code, 200, response.content)
        for item in (first, second, other):
            item.refresh_from_db()
        self.assertEqual([(i.status, i.reserved) for i in (first, second)],
                         [(StockStatus.BLOCKED, 0)] * 2)
        self.assertEqual((other.status, other.reserved), (StockStatus.AVAILABLE, 0))
        self.assertEqual(LotAssignment.objects.filter(released_at__isnull=True).count(), 0)
        self.assertEqual(self.audited("lot.block").count(), 1)

    def test_withdraw_with_order_reservation_is_400(self):
        item = stock(self.loc, self.product, self.soon, "10")
        item.reserve(D("2"))
        item.save()
        self.lot_action(self.soon, "assign")
        self.login(self.manager)
        self.assertEqual(self.lot_action(self.soon, "withdraw").status_code, 400)
        item.refresh_from_db()
        # Nada cambia: ni las retenciones se liberan ni el stock sale.
        self.assertEqual((item.on_hand, item.reserved), (D("10"), D("10")))
        self.assertIsNone(LotAssignment.objects.get().released_at)
        self.assertFalse(StockAdjustment.objects.exists())

    def test_withdraw_records_expired_adjustment(self):
        item = stock(self.loc, self.product, self.soon, "10")
        self.lot_action(self.soon, "assign")
        self.login(self.manager)
        response = self.lot_action(self.soon, "withdraw")
        self.assertEqual(response.status_code, 200, response.content)
        item.refresh_from_db()
        self.assertEqual((item.on_hand, item.reserved), (0, 0))
        adjustment = StockAdjustment.objects.get()
        self.assertEqual((adjustment.stock_item, adjustment.delta, adjustment.reason, adjustment.status,
                          adjustment.approved_by), (item, D("-10"), AdjustmentReason.EXPIRED,
                                                    AdjustmentStatus.APPROVED, self.manager))
        self.assertEqual((adjustment.movement.movement_type, adjustment.movement.quantity),
                         (MovementType.ADJUSTMENT, D("10")))
        self.assertEqual(self.audited("lot.withdraw").count(), 1)


@skipUnlessDBFeature("has_select_for_update")
class ConcurrencyTests(CommittingTestCase):
    def test_concurrent_block_and_wave_do_not_deadlock(self):
        org = make_organization("Acme")
        wh = make_warehouse("W1", org)
        product = make_product("SKU-1", org)
        lot = make_lot(product, "L1", TODAY + timedelta(days=5))
        user = make_user("op")
        for n in range(3):
            stock(make_location(wh, f"W1-A-0{n}"), product, lot, "10")
        orders = []
        for n in range(4):
            order = Order.objects.create(
                warehouse=wh, code=f"O-{n}", cutoff_at="2026-12-01T10:00:00Z", destination_address="Street 1"
            )
            OrderLine.objects.create(order=order, product=product, quantity=D("2"))
            orders.append(order)
        LotSvc().assign(wh, [lot], user)
        barrier, errors = threading.Barrier(2), []

        def run(action):
            try:
                barrier.wait(5)
                action()
            except Exception as error:  # noqa: BLE001 (se comprueba abajo)
                errors.append(error)
            finally:
                connection.close()

        threads = [
            threading.Thread(target=run, args=(lambda: LotSvc().block(lot, wh, user),)),
            threading.Thread(target=run, args=(
                lambda: OrderService().launch_picking_wave(wh, [o.uuid for o in orders], user),)),
        ]
        [t.start() for t in threads]
        [t.join(30) for t in threads]
        self.assertFalse(any(t.is_alive() for t in threads))
        # Una de las dos puede perder con un DomainError, pero nunca con un interbloqueo.
        self.assertTrue(all(isinstance(e, DomainError) for e in errors), errors)
        self.assertEqual(LotAssignment.objects.filter(released_at__isnull=True).count(), 0)
        for item in StockItem.objects.all():
            self.assertLessEqual(item.reserved, item.on_hand)
            self.assertEqual(item.reserved, sum(
                (l.quantity for l in OrderLine.objects.filter(reserved_item=item)), D("0")))
