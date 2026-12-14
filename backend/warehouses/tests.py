"""Muelles y ajustes del almacén (plano y avisos)."""
from rest_framework.test import APITestCase

from decimal import Decimal
from unittest import mock

from common.testing import make_location, make_member, make_organization, make_product, make_user, make_warehouse
from inventory.models import StockItem
from orders.models import Order
from organizations.models import OrgRole
from transfers.models import Transfer
from warehouses.api import LocationViewSet
from warehouses.models import Dock, Location, Zone, ZoneType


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
        empty.refresh_from_db()
        self.assertEqual(empty.warehouse, self.other)

    def test_a_zone_with_locations_cannot_change_warehouse(self):
        # Sus ubicaciones guardan el almacén para el UNIQUE del código: quedarían con el antiguo.
        zone = Zone.objects.create(warehouse=self.wh, zone_type=ZoneType.STORAGE, name="Z2")
        Location.objects.create(zone=zone, code="Z2-01", max_weight_kg=Decimal("1"), volume_m3=Decimal("1"))
        url = f"/api/zones/{zone.uuid}"
        moved = self.client.patch(url, {"warehouse": str(self.other.uuid)}, format="json")
        self.assertEqual((moved.status_code, "warehouse" in moved.json()), (400, True), moved.content)
        zone.locations.all().delete()
        self.assertEqual(self.client.patch(url, {"warehouse": str(self.other.uuid)}, format="json").status_code, 200)


class RoleBeforeConstraintsTests(APITestCase):
    """El rol se comprueba antes que los UNIQUE de la organización: si no, un 400 revelaría códigos de almacenes ocultos."""

    def setUp(self):
        self.org = make_organization("Acme")
        self.visible = make_warehouse("W1", self.org)
        self.hidden = make_warehouse("W2", self.org)
        make_location(self.hidden, "HIDDEN-01")
        self.operator = make_user("op")
        make_member(self.operator, self.org, OrgRole.OPERATOR, {self.visible: OrgRole.OPERATOR})
        self.client.force_login(self.operator)
        self.client.credentials(HTTP_X_ORGANIZATION=str(self.org.uuid))

    def create_location(self, code):
        return self.client.post("/api/locations", {
            "zone": str(self.visible.zones.first().uuid), "code": code,
            "max_weight_kg": "100", "volume_m3": "1.000",
        }, format="json")

    def test_a_user_without_write_role_gets_the_same_403_whether_or_not_the_code_exists(self):
        taken = self.create_location("HIDDEN-01")
        free = self.create_location("FREE-01")
        self.assertEqual((taken.status_code, free.status_code), (403, 403))
        self.assertEqual(taken.json(), free.json())

    def test_a_manager_only_collides_with_codes_of_their_own_warehouse(self):
        # El código es único por almacén: el de un almacén oculto no choca, así que no se puede sondear.
        manager = make_user("mgr")
        make_member(manager, self.org, OrgRole.MANAGER, {self.visible: OrgRole.MANAGER})
        self.client.force_login(manager)
        self.assertEqual(self.create_location("HIDDEN-01").status_code, 201)
        response = self.create_location("HIDDEN-01")
        self.assertEqual(response.status_code, 400)
        self.assertIn("code", response.json())
        mine = make_location(self.visible, "MINE-01")
        self.assertEqual(
            self.client.patch(f"/api/locations/{mine.uuid}", {"code": "FREE-01"}, format="json").status_code, 200
        )

    def test_a_user_below_the_write_role_is_refused_before_the_body_is_read(self):
        viewer = make_user("view")
        make_member(viewer, self.org, OrgRole.VIEWER, {self.visible: OrgRole.VIEWER})
        self.client.force_login(viewer)
        # Un cuerpo vacío sería un 400 por los campos que faltan; el rol va antes.
        self.assertEqual(self.client.post("/api/locations", {}, format="json").status_code, 403)
        # Igual para una ubicación oculta que para una que no existe.
        hidden = Location.objects.get(code="HIDDEN-01")
        for uuid in (hidden.uuid, "00000000-0000-4000-8000-000000000000"):
            self.assertEqual(self.client.patch(f"/api/locations/{uuid}", {}, format="json").status_code, 403)

    def test_an_org_manager_who_is_operator_in_the_warehouse_gets_the_same_403(self):
        # F14: pasa initial() por su rol de organización; solo lo para _require_write_role, antes de los UNIQUE.
        # TAKEN-01 está en su propio almacén: sin _require_write_role sería un 400 «ya existe», no un 403.
        user = make_user("orgmgr")
        make_member(user, self.org, OrgRole.MANAGER, {self.visible: OrgRole.OPERATOR})
        self.client.force_login(user)
        make_location(self.visible, "TAKEN-01")
        taken = self.create_location("TAKEN-01")
        free = self.create_location("FREE-01")
        self.assertEqual((taken.status_code, free.status_code), (403, 403))
        self.assertEqual(taken.json(), free.json())
        mine = make_location(self.visible, "MINE-01")
        taken = self.client.patch(f"/api/locations/{mine.uuid}", {"code": "TAKEN-01"}, format="json")
        free = self.client.patch(f"/api/locations/{mine.uuid}", {"code": "FREE-01"}, format="json")
        self.assertEqual((taken.status_code, free.status_code), (403, 403))
        self.assertEqual(taken.json(), free.json())

    def test_probing_a_code_by_patch_is_refused_with_the_same_403(self):
        # F32: PATCH de una ubicación visible con el código de otra que no se ve.
        mine = make_location(self.visible, "MINE-01")
        taken = self.client.patch(f"/api/locations/{mine.uuid}", {"code": "HIDDEN-01"}, format="json")
        free = self.client.patch(f"/api/locations/{mine.uuid}", {"code": "FREE-01"}, format="json")
        self.assertEqual((taken.status_code, free.status_code), (403, 403))
        self.assertEqual(taken.json(), free.json())

    def test_probing_a_warehouse_code_is_refused_with_the_same_403(self):
        taken = self.client.post("/api/warehouses", {"code": "W2", "name": "x"}, format="json")
        free = self.client.post("/api/warehouses", {"code": "W9", "name": "x"}, format="json")
        self.assertEqual((taken.status_code, free.status_code), (403, 403))
        self.assertEqual(taken.json(), free.json())

    def test_probing_a_transfer_code_is_refused_with_the_same_403(self):
        Transfer.objects.create(
            organization=self.org, code="TR-HIDDEN", source_warehouse=self.hidden,
            target_warehouse=make_warehouse("W3", self.org),
            pickup_at="2026-12-01T10:00:00Z", expected_arrival_at="2026-12-02T10:00:00Z",
        )
        body = {"source_warehouse": str(self.visible.uuid), "target_warehouse": str(self.hidden.uuid), "lines": []}
        taken = self.client.post("/api/transfers", {**body, "code": "TR-HIDDEN"}, format="json")
        free = self.client.post("/api/transfers", {**body, "code": "TR-FREE"}, format="json")
        self.assertEqual((taken.status_code, free.status_code), (403, 403))
        self.assertEqual(taken.json(), free.json())

    def test_a_manager_cannot_probe_a_transfer_code_of_a_hidden_source(self):
        # El código es único por almacén de origen: el de un traspaso que sale de un almacén oculto no choca.
        target = make_warehouse("W3", self.org)
        Transfer.objects.create(organization=self.org, code="TR-HIDDEN", source_warehouse=self.hidden, target_warehouse=target)
        manager = make_user("mgr")
        make_member(manager, self.org, OrgRole.MANAGER, {self.visible: OrgRole.MANAGER, target: OrgRole.VIEWER})
        self.client.force_login(manager)
        body = {"source_warehouse": str(self.visible.uuid), "target_warehouse": str(target.uuid), "lines": []}
        taken = self.client.post("/api/transfers", {**body, "code": "TR-HIDDEN"}, format="json")
        free = self.client.post("/api/transfers", {**body, "code": "TR-FREE"}, format="json")
        self.assertEqual((taken.status_code, free.status_code), (201, 201))

    def test_an_operator_cannot_probe_an_order_external_id_of_a_hidden_warehouse(self):
        # F29: el id externo es único por almacén, así que el de un almacén oculto no choca.
        Order.objects.create(
            warehouse=self.hidden, code="O-HIDDEN", cutoff_at="2026-12-01T10:00:00Z", destination_address="x",
            channel="shop", external_id="EXT-1",
        )
        body = {
            "warehouse": str(self.visible.uuid), "cutoff_at": "2026-12-01T10:00:00Z", "destination_address": "x",
            "channel": "shop", "lines": [],
        }
        taken = self.client.post("/api/orders", {**body, "code": "O-A", "external_id": "EXT-1"}, format="json")
        free = self.client.post("/api/orders", {**body, "code": "O-B", "external_id": "EXT-2"}, format="json")
        self.assertEqual((taken.status_code, free.status_code), (201, 201))
        # En su propio almacén el id sí choca.
        again = self.client.post("/api/orders", {**body, "code": "O-C", "external_id": "EXT-2"}, format="json")
        self.assertEqual(again.status_code, 400)
