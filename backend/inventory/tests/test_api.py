"""Acciones de stock y ajustes con aprobación."""
from decimal import Decimal

from django.db import connection
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from alerts.models import Alert, AlertType
from audit.models import AuditLog
from catalog.models import Category, Product
from common.testing import (
    audit_writes, make_location, make_member, make_organization, make_product, make_user, make_warehouse,
)
from inventory.models import MovementType, StockAdjustment, StockItem, StockMovement, StockPolicy
from inventory.services import StockSvc
from organizations.models import OrgRole

D = Decimal


class StockApiCase(APITestCase):
    def setUp(self):
        self.org = make_organization("Acme")
        self.wh = make_warehouse("W1", self.org)
        self.loc = make_location(self.wh, "W1-A-01")
        self.loc2 = make_location(self.wh, "W1-A-02")
        self.product = make_product("SKU-1", self.org)
        self.operator = make_user("op")
        make_member(self.operator, self.org, OrgRole.OPERATOR, {self.wh: OrgRole.OPERATOR})
        self.manager = make_user("mgr")
        make_member(self.manager, self.org, OrgRole.MANAGER, {self.wh: OrgRole.MANAGER})
        self.login(self.operator)

    def login(self, user):
        self.client.force_login(user)
        self.client.credentials(HTTP_X_ORGANIZATION=str(self.org.uuid))

    def enter(self, qty="10", loc=None):
        return self.client.post("/api/stock-movements/entries", {
            "warehouse": str(self.wh.uuid), "sku": "SKU-1", "quantity": qty, "location": str((loc or self.loc).uuid),
        }, format="json")

    def item(self):
        return StockItem.objects.get(location=self.loc)

    def audited(self, action):
        return AuditLog.objects.filter(action=action, organization=self.org, warehouse=self.wh)


class StockOperationTests(StockApiCase):
    def test_entry_exit_relocate_create_movements_and_audit(self):
        response = self.enter("10")
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(response.json()["movement_type"], "ENTRY")
        exits = self.client.post("/api/stock-movements/exits", {
            "warehouse": str(self.wh.uuid), "sku": "SKU-1", "quantity": "2"}, format="json")
        self.assertEqual((exits.status_code, len(exits.json())), (201, 1))
        moved = self.client.post(f"/api/stock-items/{self.item().uuid}/relocate", {
            "to_location": str(self.loc2.uuid), "quantity": "3"}, format="json")
        self.assertEqual((moved.status_code, moved.json()["movement_type"]), (201, "RELOCATION"))
        self.assertEqual(StockItem.objects.get(location=self.loc2).on_hand, D("3"))
        for action in ("stock.entry", "stock.exit", "stock.relocate"):
            self.assertEqual(self.audited(action).count(), 1, action)

    def test_exit_from_several_locations_audits_each_with_one_pass_over_the_audit_head(self):
        # F5/F21: una entrada por ubicación de origen, pero un solo bloqueo de la cabeza global.
        self.enter("3")
        self.enter("4", self.loc2)
        with CaptureQueriesContext(connection) as queries:
            response = self.client.post("/api/stock-movements/exits", {
                "warehouse": str(self.wh.uuid), "sku": "SKU-1", "quantity": "5"}, format="json")
        self.assertEqual((response.status_code, len(response.json())), (201, 2), response.content)
        self.assertEqual(self.audited("stock.exit").count(), 2)
        self.assertEqual(audit_writes(queries), (1, 1))
        self.assertIsNone(AuditLog.first_broken())

    def test_exit_beyond_available_is_400_and_writes_nothing(self):
        self.enter("5")
        audits = AuditLog.objects.count()
        response = self.client.post("/api/stock-movements/exits", {
            "warehouse": str(self.wh.uuid), "sku": "SKU-1", "quantity": "6"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual((self.item().on_hand, StockMovement.objects.count(), AuditLog.objects.count()),
                         (D("5"), 1, audits))

    def test_unknown_sku_and_other_org_uuids_are_400(self):
        body = {"warehouse": str(self.wh.uuid), "sku": "NOPE", "quantity": "1", "location": str(self.loc.uuid)}
        response = self.client.post("/api/stock-movements/entries", body, format="json")
        self.assertEqual((response.status_code, "sku" in response.json()), (400, True))
        other = make_warehouse("X1", make_organization("Other"))
        body.update(sku="SKU-1", warehouse=str(other.uuid))
        self.assertEqual(self.client.post("/api/stock-movements/entries", body, format="json").status_code, 400)

    def test_viewer_cannot_enter_stock(self):
        viewer = make_user("view")
        make_member(viewer, self.org, OrgRole.VIEWER, {self.wh: OrgRole.VIEWER})
        self.login(viewer)
        self.assertEqual(self.enter().status_code, 403)
        self.assertFalse(StockMovement.objects.exists())

    def test_status_action_holds_stock_and_validates_the_value(self):
        self.enter("5")
        url = f"/api/stock-items/{self.item().uuid}/status"
        self.assertEqual(self.client.post(url, {"status": "NOPE"}, format="json").status_code, 400)
        response = self.client.post(url, {"status": "QC_HOLD"}, format="json")
        self.assertEqual((response.status_code, response.json()["status"]), (200, "QC_HOLD"))
        self.assertEqual(self.audited("stock.status").count(), 1)

    def test_block_needs_reason_then_unblock(self):
        url = f"/api/locations/{self.loc.uuid}/block"
        self.assertEqual(self.client.post(url, {"reason": "  "}, format="json").status_code, 400)
        self.assertEqual(self.client.post(url, {}, format="json").status_code, 400)
        response = self.client.post(url, {"reason": "Broken rack"}, format="json")
        self.assertEqual((response.status_code, response.json()["status"]), (200, "BLOCKED"))
        response = self.client.post(f"/api/locations/{self.loc.uuid}/unblock")
        self.assertEqual((response.status_code, response.json()["status"]), (200, "AVAILABLE"))
        self.assertEqual((self.audited("location.block").count(), self.audited("location.unblock").count()), (1, 1))

    def test_block_reason_has_a_length_limit(self):
        # F8: el motivo se guarda en la ubicación y no tenía tope.
        url = f"/api/locations/{self.loc.uuid}/block"
        response = self.client.post(url, {"reason": "x" * 501}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("reason", response.json())
        self.loc.refresh_from_db()
        self.assertEqual((self.loc.status, self.loc.block_reason), ("AVAILABLE", ""))
        # El tope exacto sí vale.
        response = self.client.post(url, {"reason": "x" * 500}, format="json")
        self.assertEqual(response.status_code, 200)


class AdjustmentTests(StockApiCase):
    def setUp(self):
        super().setUp()
        StockSvc().register_entry(
            warehouse=self.wh, sku="SKU-1", quantity=D("10"), location=self.loc, actor=self.operator
        )

    def propose(self, delta="-3", **extra):
        return self.client.post("/api/stock-adjustments", {
            "stock_item": str(self.item().uuid), "delta": delta, "reason": "DAMAGE", "justification": "Broken", **extra,
        }, format="json")

    def test_operator_adjustment_waits_and_raises_alert(self):
        response = self.propose()
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual((body["status"], body["movement"]), ("PROPOSED", None))
        self.assertEqual(self.item().on_hand, D("10"))
        alert = Alert.objects.get(target_ref=body["uuid"])
        self.assertEqual((alert.alert_type, alert.severity, alert.warehouse, alert.resolved_at is None),
                         (AlertType.ADJUSTMENT_PENDING_APPROVAL, "WARNING", self.wh, True))
        self.assertEqual(self.audited("adjustment.propose").count(), 1)

    def test_manager_adjustment_applies_at_once(self):
        self.login(self.manager)
        body = self.propose("2").json()
        self.assertEqual(body["status"], "APPROVED")
        self.assertIsNotNone(body["movement"])
        self.assertEqual(self.item().on_hand, D("12"))
        self.assertFalse(Alert.objects.filter(target_ref=body["uuid"], resolved_at__isnull=True).exists())

    def test_org_manager_who_is_only_warehouse_operator_waits_for_approval(self):
        user = make_user("half")
        make_member(user, self.org, OrgRole.MANAGER, {self.wh: OrgRole.OPERATOR})
        self.login(user)
        body = self.propose().json()
        self.assertEqual((body["status"], body["movement"]), ("PROPOSED", None))
        self.assertEqual(self.item().on_hand, D("10"))
        self.assertTrue(Alert.objects.filter(target_ref=body["uuid"], resolved_at__isnull=True).exists())
        self.assertEqual(StockMovement.objects.filter(movement_type=MovementType.ADJUSTMENT).count(), 0)

    def test_approve_twice_creates_one_movement(self):
        uuid = self.propose().json()["uuid"]
        self.assertEqual(self.client.post(f"/api/stock-adjustments/{uuid}/approve").status_code, 403)
        self.login(self.manager)
        first = self.client.post(f"/api/stock-adjustments/{uuid}/approve")
        self.assertEqual((first.status_code, first.json()["status"]), (200, "APPROVED"))
        self.assertEqual(self.client.post(f"/api/stock-adjustments/{uuid}/approve").status_code, 400)
        self.assertEqual(StockMovement.objects.filter(movement_type=MovementType.ADJUSTMENT).count(), 1)
        self.assertEqual(self.item().on_hand, D("7"))
        self.assertFalse(Alert.objects.filter(target_ref=uuid, resolved_at__isnull=True).exists())
        self.assertEqual(self.audited("adjustment.approve").count(), 1)

    def test_reject_needs_reason_and_resolves_the_alert(self):
        uuid = self.propose().json()["uuid"]
        self.login(self.manager)
        url = f"/api/stock-adjustments/{uuid}/reject"
        self.assertEqual(self.client.post(url, {"reason": " "}, format="json").status_code, 400)
        response = self.client.post(url, {"reason": "Recount first"}, format="json")
        self.assertEqual((response.status_code, response.json()["status"]), (200, "REJECTED"))
        self.assertEqual(StockAdjustment.objects.get().rejection_reason, "Recount first")
        self.assertEqual(self.item().on_hand, D("10"))
        self.assertFalse(Alert.objects.filter(resolved_at__isnull=True).exists())
        self.assertEqual(self.client.post(f"/api/stock-adjustments/{uuid}/approve").status_code, 400)
        self.assertEqual(self.audited("adjustment.reject").count(), 1)

    def test_adjustment_below_zero_is_400(self):
        self.assertEqual(self.propose("-11").status_code, 400)
        self.login(self.manager)
        self.assertEqual(self.propose("-11").status_code, 400)
        self.assertEqual(self.propose("0").status_code, 400)
        self.assertEqual(self.propose("1", justification=" ").status_code, 400)
        self.assertFalse(StockAdjustment.objects.exists())
        self.assertEqual(self.item().on_hand, D("10"))


class ImportTests(StockApiCase):
    """POST /api/stock-items/import: todo o nada."""

    def setUp(self):
        super().setUp()
        self.login(self.manager)

    def row(self, sku, **extra):
        return {"sku": sku, "name": f"Nuevo {sku}", "category": "Embalaje", "warehouse": "W1", "location": "W1-A-01",
                "quantity": "5", "min_qty": "2", **extra}

    def post(self, *items):
        return self.client.post("/api/stock-items/import", {"items": list(items)}, format="json")

    def test_creates_category_product_policy_and_entry(self):
        response = self.post(self.row("NU-1", unit_cost="1.50"), self.row("NU-2", quantity="0", category="embalaje"))
        self.assertEqual((response.status_code, response.json()), (201, {"created": 2}), response.content)
        self.assertEqual(Category.objects.filter(organization=self.org).count(), 1)
        self.assertEqual(Product.objects.get(sku="NU-1").unit_cost, D("1.50"))
        self.assertEqual(StockPolicy.objects.get(product__sku="NU-1", warehouse=self.wh).max_qty, D("5"))
        self.assertEqual(StockItem.objects.get(product__sku="NU-1").on_hand, D("5"))
        # Sin cantidad no hay entrada, pero sí política.
        self.assertFalse(StockItem.objects.filter(product__sku="NU-2").exists())
        self.assertEqual(self.audited("stock.entry").count(), 1)

    def test_audits_every_entry_with_one_pass_over_the_audit_head(self):
        # F5/F25: hasta MAX_ITEMS entradas, pero un solo bloqueo de la cabeza global para todas.
        with CaptureQueriesContext(connection) as queries:
            response = self.post(self.row("NU-1"), self.row("NU-2"), self.row("NU-3", location="W1-A-02"))
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(self.audited("stock.entry").count(), 3)
        self.assertEqual(audit_writes(queries), (1, 1))
        self.assertIsNone(AuditLog.first_broken())

    def test_only_zero_quantities_write_no_audit(self):
        with CaptureQueriesContext(connection) as queries:
            response = self.post(self.row("NU-1", quantity="0"))
        self.assertEqual(response.status_code, 201, response.content)
        self.assertEqual(audit_writes(queries), (0, 0))

    def test_one_bad_row_writes_nothing(self):
        for bad, message in [
            (self.row("NU-3", location="W1-Z-99"), "Artículo 3: la ubicación W1-Z-99 no está en W1."),
            (self.row("NU-1"), "Artículo 3: el SKU NU-1 está repetido para W1."),
            (self.row("NU-3", name=""), "Artículo 3: el SKU NU-3 es nuevo y necesita nombre y categoría."),
            (self.row("NU-3", warehouse="W9"), "Artículo 3: no existe el almacén W9."),
            (self.row("NU-3", location="W1-A-02"), "Artículo 3: la ubicación W1-A-02 está bloqueada."),
        ]:
            if not self.loc2.is_blocked:
                self.loc2.block("Inventario", self.manager)
            response = self.post(self.row("NU-1"), self.row("NU-2"), bad)
            self.assertEqual((response.status_code, response.json()), (400, {"items": [message]}))
        response = self.post(self.row("NU-1"), self.row("NU-2", quantity="-1"))
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response.json()["items"][0].startswith("Artículo 2: cantidad: "), response.content)
        self.assertEqual(self.post().status_code, 400)
        self.assertFalse(Product.objects.filter(sku__startswith="NU-").exists())
        self.assertFalse(StockMovement.objects.exists())

    def test_a_failure_while_saving_rolls_back_the_earlier_rows(self):
        # Un SKU que solo cambia en mayúsculas lo rechaza la restricción del modelo, al guardar el producto.
        response = self.post(self.row("NU-1"), self.row("sku-1"))
        self.assertEqual(response.status_code, 400, response.content)
        self.assertTrue(response.json()["items"][0].startswith("Artículo 2: "))
        self.assertFalse(Product.objects.filter(sku__startswith="NU-").exists())
        self.assertFalse(StockMovement.objects.exists())

    def test_an_existing_sku_needs_no_name_and_one_already_in_the_warehouse_is_400(self):
        wh2 = make_warehouse("W2", self.org)
        make_location(wh2, "W2-A-01")
        self.manager.memberships.get().warehouse_access.create(warehouse=wh2, role=OrgRole.MANAGER)
        response = self.post({"sku": "SKU-1", "warehouse": "W2", "location": "W2-A-01", "quantity": "3", "min_qty": "1"})
        self.assertEqual(response.status_code, 201, response.content)
        response = self.post({"sku": "SKU-1", "warehouse": "W2", "location": "W2-A-01", "quantity": "3", "min_qty": "1"})
        self.assertEqual(response.json(), {"items": ["Artículo 1: el SKU SKU-1 ya existe en W2."]})

    def test_needs_manager_in_the_organization_and_in_each_warehouse(self):
        self.login(self.operator)
        self.assertEqual(self.post(self.row("NU-1")).status_code, 403)
        # Un almacén que no ve no existe para él, y uno que solo ve como VIEWER es 403.
        self.login(self.manager)
        hidden = make_warehouse("W2", self.org)
        make_location(hidden, "W2-A-01")
        self.assertEqual(self.post(self.row("NU-1", warehouse="W2", location="W2-A-01")).json(),
                         {"items": ["Artículo 1: no existe el almacén W2."]})
        self.manager.memberships.get().warehouse_access.create(warehouse=hidden, role=OrgRole.VIEWER)
        self.assertEqual(self.post(self.row("NU-1", warehouse="W2", location="W2-A-01")).status_code, 403)
        self.assertFalse(Product.objects.filter(sku="NU-1").exists())
