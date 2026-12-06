"""Muelles y ajustes del almacén (plano y avisos)."""
from rest_framework.test import APITestCase

from decimal import Decimal
from unittest import mock

from common.testing import make_location, make_member, make_organization, make_product, make_user, make_warehouse
from inventory.models import StockItem
from organizations.models import OrgRole
from warehouses.api import LocationViewSet
from warehouses.models import Dock, Location, Zone


class WarehouseSettingsTests(APITestCase):
    def setUp(self):
        self.org = make_organization("Acme")
        self.wh = make_warehouse("W1", self.org)
        self.manager = make_user("mgr")
        make_member(self.manager, self.org, OrgRole.MANAGER, {self.wh: OrgRole.MANAGER})
        self.client.force_login(self.manager)
        self.client.credentials(HTTP_X_ORGANIZATION=str(self.org.uuid))
        self.url = f"/api/warehouses/{self.wh.uuid}"

    def test_manager_edits_layout_and_warnings_but_not_the_rest(self):
        response = self.client.patch(f"{self.url}/layout", {
            "layout": {"rows": 3}, "occupancy_warning_pct": 90, "name": "Hacked", "is_active": False,
        }, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.wh.refresh_from_db()
        self.assertEqual((self.wh.layout, self.wh.occupancy_warning_pct), ({"rows": 3}, 90))
        self.assertEqual((self.wh.name, self.wh.is_active), ("Warehouse W1", True))
        self.assertEqual(self.client.patch(self.url, {"name": "n"}, format="json").status_code, 403)

    def test_invalid_layout_and_thresholds_are_400(self):
        for body, field in (
            ({"layout": [1]}, "layout"), ({"occupancy_warning_pct": 101}, "occupancy_warning_pct"),
            ({"expiry_critical_days": 31}, None),
        ):
            with self.subTest(body=body):
                response = self.client.patch(f"{self.url}/layout", body, format="json")
                self.assertEqual(response.status_code, 400)
                if field:
                    self.assertIn(field, response.json())

    def test_operator_cannot_edit_layout(self):
        op = make_user("op")
        make_member(op, self.org, OrgRole.OPERATOR, {self.wh: OrgRole.OPERATOR})
        self.client.force_login(op)
        self.assertEqual(self.client.patch(f"{self.url}/layout", {"layout": {}}, format="json").status_code, 403)

    def test_administrator_patches_is_active_on_the_main_route(self):
        admin = make_user("root")
        make_member(admin, self.org, OrgRole.ADMINISTRATOR)
        self.client.force_login(admin)
        self.assertEqual(self.client.patch(self.url, {"is_active": False}, format="json").status_code, 200)
        self.wh.refresh_from_db()
        self.assertFalse(self.wh.is_active)


class DockTests(APITestCase):
    def setUp(self):
        self.org = make_organization("Acme")
        self.wh = make_warehouse("W1", self.org)
        self.client.credentials(HTTP_X_ORGANIZATION=str(self.org.uuid))

    def test_manager_creates_docks_and_code_is_unique_per_warehouse(self):
        manager = make_user("mgr")
        make_member(manager, self.org, OrgRole.MANAGER, {self.wh: OrgRole.MANAGER})
        self.client.force_login(manager)
        body = {"warehouse": str(self.wh.uuid), "code": "D1", "direction": "INBOUND"}
        self.assertEqual(self.client.post("/api/docks", body, format="json").status_code, 201)
        self.assertEqual(self.client.post("/api/docks", body, format="json").status_code, 400)
        self.assertEqual(Dock.objects.count(), 1)

    def test_operator_cannot_create_docks(self):
        op = make_user("op")
        make_member(op, self.org, OrgRole.OPERATOR, {self.wh: OrgRole.OPERATOR})
        self.client.force_login(op)
        body = {"warehouse": str(self.wh.uuid), "code": "D1", "direction": "INBOUND"}
        self.assertEqual(self.client.post("/api/docks", body, format="json").status_code, 403)
        self.assertFalse(Dock.objects.exists())


class LocationBlockModelTests(APITestCase):
    """F8: el tope del motivo también vale para quien llame al modelo sin pasar por la API."""

    def setUp(self):
        self.org = make_organization("Acme")
        self.loc = make_location(make_warehouse("W1", self.org), "W1-1")
        self.user = make_user("op")

    def test_a_reason_over_the_limit_is_refused_and_nothing_is_saved(self):
        with self.assertRaises(ValueError):
            self.loc.block("x" * 501, self.user)
        self.loc.refresh_from_db()
        self.assertEqual((self.loc.status, self.loc.block_reason), ("AVAILABLE", ""))

    def test_a_reason_at_the_limit_is_saved(self):
        self.loc.block("x" * 500, self.user)
        self.loc.refresh_from_db()
        self.assertEqual((self.loc.status, len(self.loc.block_reason)), ("BLOCKED", 500))


class PartialUpdateTests(APITestCase):
    def setUp(self):
        self.org = make_organization("Acme")
        self.wh, self.other = make_warehouse("W1", self.org), make_warehouse("W2", self.org)
        admin = make_user("adm")
        make_member(admin, self.org, OrgRole.ADMINISTRATOR)
        self.client.force_login(admin)
        self.client.credentials(HTTP_X_ORGANIZATION=str(self.org.uuid))
        self.loc = make_location(self.wh, "W1-1")

    def test_patch_does_not_overwrite_columns_written_after_the_read(self):
        original = LocationViewSet.get_object

        def get_then_block(view):
            obj = original(view)  # lo lee AVAILABLE y, antes de guardar, otra petición lo bloquea
            Location.objects.filter(pk=obj.pk).update(status="BLOCKED", block_reason="wet")
            return obj

        with mock.patch.object(LocationViewSet, "get_object", get_then_block):
            response = self.client.patch(f"/api/locations/{self.loc.uuid}", {"aisle": "B"}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.loc.refresh_from_db()
        self.assertEqual((self.loc.aisle, self.loc.status, self.loc.block_reason), ("B", "BLOCKED", "wet"))

    def test_zone_and_location_with_stock_cannot_change_warehouse(self):
        StockItem.objects.create(location=self.loc, product=make_product("P", self.org), on_hand=Decimal("1"))
        zone_other = self.other.zones.get()
        moved = self.client.patch(f"/api/zones/{self.wh.zones.get().uuid}", {"warehouse": str(self.other.uuid), "name": "Moved"}, format="json")
        self.assertEqual((moved.status_code, "warehouse" in moved.json()), (400, True), moved.content)
        moved = self.client.patch(f"/api/locations/{self.loc.uuid}", {"zone": str(zone_other.uuid)}, format="json")
        self.assertEqual((moved.status_code, "zone" in moved.json()), (400, True))
        empty = make_location(self.wh, "W1-2")
        ok = self.client.patch(f"/api/locations/{empty.uuid}", {"zone": str(zone_other.uuid)}, format="json")
        self.assertEqual(ok.status_code, 200, ok.content)
