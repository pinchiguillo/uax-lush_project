from datetime import timedelta
from decimal import Decimal

from django.core.cache import cache
from django.db import IntegrityError, transaction
from django.utils import timezone
from rest_framework.test import APITestCase

from alerts.models import Alert, AlertType
from audit.models import AuditLog
from common.testing import (
    make_location, make_lot, make_member, make_organization, make_product, make_user, make_warehouse,
)
from inventory.models import (
    AdjustmentReason, AdjustmentStatus, CountLine, CycleCount, MovementType, StockAdjustment, StockItem,
    StockMovement, StockPolicy,
)
from orders.models import Order, OrderStatus
from organizations.models import OrgRole, Organization, OrganizationSettings, WarehouseAccess
from receiving.models import Reception
from reports.models import ScheduledExport

D = Decimal
A, M, V = OrgRole.ADMINISTRATOR, OrgRole.MANAGER, OrgRole.VIEWER


class DashboardTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.org = make_organization("Acme")
        self.w1, self.w2 = make_warehouse("W1", self.org), make_warehouse("W2", self.org)
        self.l1, self.l1b = make_location(self.w1, "W1-1"), make_location(self.w1, "W1-2")
        self.l2 = make_location(self.w2, "W2-1")
        self.viewer = make_user("v")
        make_member(self.viewer, self.org, V, {self.w1: V})
        self.admin = make_user("a")
        make_member(self.admin, self.org, A)

    def get(self, user, query=""):
        self.client.force_login(user)
        return self.client.get(f"/api/dashboard{query}", HTTP_X_ORGANIZATION=str(self.org.uuid))

    def stock(self, loc, product, qty, lot=None):
        return StockItem.objects.create(location=loc, product=product, on_hand=D(qty), lot=lot)

    def test_dashboard_counts_only_visible_warehouses(self):
        p = make_product("P", self.org, unit_cost=D("2.50"))
        self.stock(self.l1, p, "4")
        self.stock(self.l2, p, "100")
        past = timezone.now() - timedelta(hours=1)
        for wh, code, status in ((self.w1, "O1", OrderStatus.PENDING), (self.w2, "O2", OrderStatus.PENDING),
                                 (self.w1, "O3", OrderStatus.SHIPPED)):
            Order.objects.create(warehouse=wh, code=code, status=status, cutoff_at=past, destination_address="x")
        for wh in (self.w1, self.w2):
            Alert.objects.create(warehouse=wh, alert_type=AlertType.BELOW_MIN, severity="WARNING", target_ref="t")
            StockPolicy.objects.create(product=p, warehouse=wh, min_qty=D("10"), max_qty=D("20"))
        AuditLog.append(action="x.y", target_ref="1", warehouse_id=self.w1.pk, organization=self.org)
        AuditLog.append(action="x.z", target_ref="2", warehouse_id=self.w2.pk, organization=self.org)

        body = self.get(self.viewer).json()
        self.assertEqual(
            (body["inventory_value"], body["below_min"], body["out_of_stock"], body["orders_by_status"],
             body["late_orders"], body["open_alerts"]),
            ("10.00", 1, 0, {"PENDING": 1, "SHIPPED": 1}, 1, 1),
        )
        self.assertEqual([w["code"] for w in body["warehouses"]], ["W1"])
        self.assertEqual([a["action"] for a in body["recent_activity"]], ["x.y"])
        self.assertEqual(self.get(self.admin).json()["inventory_value"], "260.00")
        # Un almacén no visible es un 404, igual que uno mal formado.
        self.assertEqual(self.get(self.viewer, f"?warehouse={self.w2.uuid}").status_code, 404)
        self.assertEqual(self.get(self.viewer, "?warehouse=nope").status_code, 404)
        only = self.get(self.admin, f"?warehouse={self.w2.uuid}").json()
        self.assertEqual((only["inventory_value"], [w["code"] for w in only["warehouses"]]), ("250.00", ["W2"]))

    def test_inventory_value_ignores_products_without_cost(self):
        self.stock(self.l1, make_product("A", self.org, unit_cost=D("3")), "2")
        self.stock(self.l1b, make_product("B", self.org), "50")
        self.assertEqual(self.get(self.viewer).json()["inventory_value"], "6.00")

    def test_policies_expiring_lots_and_occupancy(self):
        p, q = make_product("P", self.org), make_product("Q", self.org)
        today = timezone.localdate()
        soon = make_lot(p, "L1", today + timedelta(days=5))
        far = make_lot(p, "L2", today + timedelta(days=90))
        self.stock(self.l1, p, "1", soon)
        self.stock(self.l1b, p, "0", far)
        StockPolicy.objects.create(product=p, warehouse=self.w1, min_qty=D("5"), max_qty=D("9"))
        StockPolicy.objects.create(product=q, warehouse=self.w1, min_qty=D("5"), max_qty=D("9"))
        body = self.get(self.viewer).json()
        # q no tiene stock: está bajo el mínimo y agotado; p solo está bajo el mínimo.
        self.assertEqual((body["below_min"], body["out_of_stock"], body["expiring_lots"]), (2, 1, 1))
        self.assertEqual(body["warehouses"][0]["occupancy_pct"], 50.0)
        # Un almacén sin ubicaciones no divide entre cero.
        empty = make_warehouse("W3", self.org)
        make_member(self.admin, make_organization("Other"), A)
        self.assertEqual(
            [w["occupancy_pct"] for w in self.get(self.admin, f"?warehouse={empty.uuid}").json()["warehouses"]], [0])

    def test_a_product_with_only_expired_stock_counts_as_out_of_stock(self):
        p = make_product("P", self.org)
        self.stock(self.l1, p, "50", make_lot(p, "L1", timezone.localdate() - timedelta(days=1)))
        StockPolicy.objects.create(product=p, warehouse=self.w1, min_qty=D("5"), max_qty=D("9"))
        body = self.get(self.viewer).json()
        self.assertEqual((body["below_min"], body["out_of_stock"]), (1, 1))

    def test_dashboard_is_cached_per_member(self):
        p = make_product("P", self.org, unit_cost=D("1"))
        self.stock(self.l1, p, "1")
        self.assertEqual(self.get(self.viewer).json()["inventory_value"], "1.00")
        StockItem.objects.update(on_hand=D("5"))
        self.assertEqual(self.get(self.viewer).json()["inventory_value"], "1.00")
        self.assertEqual(self.get(self.admin).json()["inventory_value"], "5.00")

    def test_dashboard_cache_follows_the_warehouse_access(self):
        self.assertEqual([w["code"] for w in self.get(self.viewer).json()["warehouses"]], ["W1"])
        # Sin limpiar la caché: se le quita el acceso a W1 y se le da el de W2.
        WarehouseAccess.objects.filter(membership__user=self.viewer).update(warehouse=self.w2)
        self.assertEqual([w["code"] for w in self.get(self.viewer).json()["warehouses"]], ["W2"])

    def test_dashboard_warehouse_param_is_normalized_in_the_key(self):
        p = make_product("P", self.org, unit_cost=D("1"))
        self.stock(self.l1, p, "1")
        self.get(self.admin, f"?warehouse={str(self.w1.uuid).upper()}")
        StockItem.objects.update(on_hand=D("5"))
        # Misma clave aunque el uuid llegue en mayúsculas: sirve el panel cacheado.
        self.assertEqual(self.get(self.admin, f"?warehouse={self.w1.uuid}").json()["inventory_value"], "1.00")

    def test_dashboard_needs_login_and_header(self):
        self.assertEqual(self.client.get("/api/dashboard").status_code, 401)
        self.client.force_login(self.viewer)
        self.assertEqual(self.client.get("/api/dashboard").status_code, 404)


class ScheduledExportTests(APITestCase):
    def setUp(self):
        self.org = make_organization("Acme")
        self.admin, self.manager = make_user("a"), make_user("m")
        make_member(self.admin, self.org, A)
        make_member(self.manager, self.org, M)
        self.export = ScheduledExport.objects.create(
            organization=self.org, name="Cierre", report="INVENTORY", frequency="DAILY")

    def call(self, user, method, path="/api/scheduled-exports", data=None):
        self.client.force_login(user)
        return getattr(self.client, method)(
            path, data, format="json", HTTP_X_ORGANIZATION=str(self.org.uuid))

    def test_scheduled_export_toggle_needs_admin(self):
        url = f"/api/scheduled-exports/{self.export.uuid}"
        self.assertEqual(self.call(self.manager, "get").status_code, 200)
        self.assertEqual(self.call(self.manager, "patch", url, {"enabled": False}).status_code, 403)
        self.assertEqual(self.call(self.manager, "post", data={
            "name": "N", "report": "LOTS", "frequency": "WEEKLY"}).status_code, 403)
        self.assertTrue(ScheduledExport.objects.get().enabled)
        self.assertEqual(self.call(self.admin, "patch", url, {"enabled": False}).status_code, 200)
        self.assertFalse(ScheduledExport.objects.get().enabled)
        created = self.call(self.admin, "post", data={"name": "N", "report": "LOTS", "frequency": "WEEKLY"})
        self.assertEqual((created.status_code, created.json()["enabled"]), (201, True))
        self.assertEqual(self.call(self.admin, "post", data={
            "name": "N", "report": "NOPE", "frequency": "WEEKLY"}).status_code, 400)


class TaxIdTests(APITestCase):
    def test_tax_id_is_unique_unless_empty(self):
        orgs = [Organization.objects.create(name=f"O{i}") for i in range(4)]
        for org in orgs[:2]:
            OrganizationSettings.objects.update_or_create(organization=org, defaults={"tax_id": ""})
        OrganizationSettings.objects.update_or_create(organization=orgs[2], defaults={"tax_id": "B1"})
        with self.assertRaises(IntegrityError), transaction.atomic():
            OrganizationSettings.objects.update_or_create(organization=orgs[3], defaults={"tax_id": "B1"})


class AnalyticsTests(APITestCase):
    def setUp(self):
        cache.clear()
        self.org = make_organization("Acme")
        self.w1, self.w2 = make_warehouse("W1", self.org), make_warehouse("W2", self.org)
        self.l1, self.l1b = make_location(self.w1, "W1-1"), make_location(self.w1, "W1-2")
        self.l2 = make_location(self.w2, "W2-1")
        self.viewer = make_user("v")
        make_member(self.viewer, self.org, V, {self.w1: V})
        self.pa = make_product("A", self.org, abc_class="A", unit_cost=D("2"))
        self.pb = make_product("B", self.org, abc_class="B")

    def get(self, query="", user=None):
        self.client.force_login(user or self.viewer)
        return self.client.get(f"/api/reports/analytics{query}", HTTP_X_ORGANIZATION=str(self.org.uuid))

    def move(self, kind, qty, product=None, wh=None, ago=1):
        loc = self.l1 if (wh or self.w1) == self.w1 else self.l2
        kwargs = {"to_location": loc} if kind == MovementType.ENTRY else {"from_location": loc}
        return StockMovement.objects.create(
            warehouse=wh or self.w1, movement_type=kind, product=product or self.pa, quantity=D(qty),
            actor=self.viewer, occurred_at=timezone.now() - timedelta(days=ago), **kwargs)

    def test_rotation_days(self):
        StockItem.objects.create(location=self.l1, product=self.pa, on_hand=D("60"))
        StockItem.objects.create(location=self.l2, product=self.pa, on_hand=D("999"))
        self.move(MovementType.EXIT, "6")
        self.move(MovementType.TRANSFER_OUT, "4")
        self.move(MovementType.EXIT, "50", ago=20)  # fuera del periodo
        self.move(MovementType.ENTRY, "50")  # no es salida
        # 60 en mano y 10 de salida en 7 días: 60 / (10 / 7) = 42 días.
        self.assertEqual(self.get("?days=7").json()["rotation_days"], 42.0)

    def test_rotation_days_is_null_without_exits(self):
        StockItem.objects.create(location=self.l1, product=self.pa, on_hand=D("5"))
        self.assertIsNone(self.get().json()["rotation_days"])

    def test_abc_counts_per_class(self):
        StockItem.objects.create(location=self.l1, product=self.pa, on_hand=D("5"))
        StockItem.objects.create(location=self.l1b, product=self.pa, on_hand=D("5"))
        StockItem.objects.create(location=self.l1b, product=self.pb, on_hand=D("5"))
        StockItem.objects.create(location=self.l1, product=self.pb, on_hand=D("0"))
        for _ in range(3):
            self.move(MovementType.EXIT, "1")
        self.move(MovementType.EXIT, "1", product=self.pb)
        count = CycleCount.objects.create(warehouse=self.w1, code="CC-1", zone=self.l1.zone)
        for qty in ("5", "4", None):
            CountLine.objects.create(count=count, location=self.l1, product=self.pa, expected_qty=D("5"), counted_qty=qty)
        CountLine.objects.create(count=count, location=self.l1, product=self.pb, expected_qty=D("5"), counted_qty=D("5"))
        abc = {r["abc_class"]: r for r in self.get().json()["abc"]}
        self.assertEqual(abc["A"], {"abc_class": "A", "products": 1, "exit_lines": 3, "exit_lines_pct": 75.0,
                                    "locations": 2, "count_accuracy_pct": 50.0})
        self.assertEqual(abc["B"], {"abc_class": "B", "products": 1, "exit_lines": 1, "exit_lines_pct": 25.0,
                                    "locations": 1, "count_accuracy_pct": 100.0})
        self.assertEqual(abc["C"], {"abc_class": "C", "products": 0, "exit_lines": 0, "exit_lines_pct": 0,
                                    "locations": 0, "count_accuracy_pct": None})

    def test_shrinkage_groups_by_reason(self):
        item = StockItem.objects.create(location=self.l1, product=self.pa, on_hand=D("100"))
        now = timezone.now()

        def adjust(delta, reason, status=AdjustmentStatus.APPROVED, decided=now):
            StockAdjustment.objects.create(
                stock_item=item, delta=D(delta), reason=reason, justification="x", proposed_by=self.viewer,
                status=status, decided_at=decided)
        adjust("-3", AdjustmentReason.DAMAGE)
        adjust("-2", AdjustmentReason.DAMAGE)
        adjust("-1", AdjustmentReason.EXPIRED)
        adjust("5", AdjustmentReason.LOSS)  # positivo: no es merma
        adjust("-9", AdjustmentReason.LOSS, status=AdjustmentStatus.PROPOSED)
        adjust("-9", AdjustmentReason.LOSS, decided=now - timedelta(days=60))
        self.move(MovementType.COUNT_CORRECTION, "4")
        self.move(MovementType.COUNT_CORRECTION, "7", wh=self.w2)  # almacén no visible
        rows = {r["reason"]: r for r in self.get().json()["shrinkage"]}
        self.assertEqual(rows["DAMAGE"], {"reason": "DAMAGE", "warehouse": "W1", "incidents": 2,
                                          "units": "5.000", "value": "10.00"})
        self.assertEqual((rows["EXPIRED"]["units"], rows["EXPIRED"]["value"]), ("1.000", "2.00"))
        self.assertEqual((rows["COUNT_CORRECTION"]["incidents"], rows["COUNT_CORRECTION"]["units"]), (1, "4.000"))
        self.assertEqual(sorted(rows), ["COUNT_CORRECTION", "DAMAGE", "EXPIRED"])

    def test_reception_delay_and_shipped_per_day(self):
        now = timezone.now()
        for code, late in (("R1", 10), ("R2", 30)):
            Reception.objects.create(warehouse=self.w1, code=code, expected_at=now - timedelta(hours=2),
                                     received_at=now - timedelta(hours=2) + timedelta(minutes=late))
        Reception.objects.create(warehouse=self.w1, code="R3", expected_at=now)  # sin recibir
        for i, shipped in enumerate((now, now - timedelta(days=1), now - timedelta(days=40), None)):
            Order.objects.create(warehouse=self.w1, code=f"O{i}", shipped_at=shipped, cutoff_at=now,
                                 destination_address="x")
        wh = self.get("?days=7").json()["warehouses"]
        self.assertEqual(wh, [{"uuid": str(self.w1.uuid), "reception_delay_minutes": 20.0,
                               "orders_shipped": 2, "shipped_per_day": 0.29}])

    def test_only_visible_warehouses(self):
        StockItem.objects.create(location=self.l1, product=self.pa, on_hand=D("1"))
        StockItem.objects.create(location=self.l2, product=self.pa, on_hand=D("50"))
        body = self.get().json()
        self.assertEqual([w["uuid"] for w in body["warehouses"]], [str(self.w1.uuid)])
        self.assertEqual(body["abc"][0]["locations"], 1)
        self.assertEqual(self.get(f"?warehouse={self.w2.uuid}").status_code, 404)

    def test_bad_days_is_400(self):
        for days in ("1", "abc", "0"):
            self.assertEqual(self.get(f"?days={days}").status_code, 400)
        self.assertEqual(self.get("?days=90").json()["days"], 90)

    def test_analytics_is_cached_and_needs_login(self):
        self.assertIsNone(self.get().json()["rotation_days"])
        StockItem.objects.create(location=self.l1, product=self.pa, on_hand=D("5"))
        self.move(MovementType.EXIT, "1")
        self.assertIsNone(self.get().json()["rotation_days"])
        self.client.logout()
        self.assertEqual(self.client.get("/api/reports/analytics").status_code, 401)
