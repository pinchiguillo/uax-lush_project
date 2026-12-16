"""Aislamiento de la API entre organizaciones y entre almacenes, y roles de escritura."""
from decimal import Decimal

from django.urls import get_resolver, resolve
from rest_framework import serializers
from rest_framework.test import APITestCase

from alerts.models import Alert
from audit.models import AuditLog
from catalog.models import Category, Product, Supplier
from common.api import OrgScopedMixin
from common.permissions import OrganizationMember
from common.testing import (
    make_location, make_lot, make_member, make_organization, make_product, make_user, make_warehouse,
)
from core.test_api import api_routes
from integrations.models import ChannelConnection
from inventory.models import CycleCount, LotAssignment, MovementType, StockAdjustment, StockItem, StockMovement, StockPolicy
from orders.models import Order, OrderLine
from receiving.models import Reception
from reports.models import ScheduledExport
from transfers.models import Transfer
from organizations.models import Invitation, LegalChangeRequest, Membership, OrgRole, WarehouseAccess, WarehouseRole
from warehouses.models import Dock, Zone


def as_org(client, org):
    client.credentials(HTTP_X_ORGANIZATION=str(org.uuid))


class IsolationTestCase(APITestCase):
    def setUp(self):
        self.a = make_organization("Org A")
        self.b = make_organization("Org B")
        self.wa = make_warehouse("WA", self.a)
        self.wb = make_warehouse("WB", self.b)
        self.user = make_user("bea")
        self.client.force_login(self.user)

    def login(self, org, role, warehouses=None):
        make_member(self.user, org, role, warehouses)
        as_org(self.client, org)

    def rows_of_a(self):
        """Una fila de cada recurso de la API, en la organización A."""
        wa, user = self.wa, self.user
        loc = make_location(wa, "WA-A-01")
        product = make_product("SKU-A", self.a)
        order = Order.objects.create(
            warehouse=wa, code="O-1", cutoff_at="2026-12-01T10:00:00Z", destination_address="Street 1"
        )
        item = StockItem.objects.create(location=loc, product=product, on_hand=Decimal("5"))
        return {
            "warehouses": wa,
            "zones": wa.zones.get(),
            "locations": loc,
            "categories": Category.objects.create(organization=self.a, name="Cat"),
            "suppliers": Supplier.objects.create(organization=self.a, name="Sup"),
            "products": product,
            "lots": make_lot(product, "L1"),
            "stock-items": item,
            "stock-policies": StockPolicy.objects.create(
                product=product, warehouse=wa, min_qty=Decimal("1"), max_qty=Decimal("9")
            ),
            "stock-movements": StockMovement.objects.create(
                warehouse=wa, movement_type=MovementType.ENTRY, product=product, quantity=Decimal("5"),
                actor=user, to_location=loc,
            ),
            "stock-adjustments": StockAdjustment.objects.create(
                stock_item=item, delta=Decimal("1"), reason="OTHER", justification="x", proposed_by=user
            ),
            "lot-assignments": LotAssignment.objects.create(
                stock_item=item, quantity=Decimal("1"), assigned_by=user
            ),
            "cycle-counts": CycleCount.objects.create(warehouse=wa, code="CC-1", zone=wa.zones.get()),
            "orders": order,
            "order-lines": OrderLine.objects.create(order=order, product=product, quantity=Decimal("1")),
            "docks": Dock.objects.create(warehouse=wa, code="D1", direction="INBOUND"),
            "receptions": Reception.objects.create(warehouse=wa, code="RC-1", expected_at="2026-12-01T10:00:00Z"),
            "transfers": Transfer.objects.create(
                organization=self.a, code="TR-1", source_warehouse=wa, target_warehouse=make_warehouse("WA2", self.a)
            ),
            "alerts": Alert.objects.create(
                warehouse=wa, alert_type="OUT_OF_STOCK", severity="CRITICAL", target_ref="SKU-A"
            ),
            "channel-connections": ChannelConnection.objects.create(
                organization=self.a, kind="ESHOP", platform="shopify", secret_ref="X"
            ),
            "scheduled-exports": ScheduledExport.objects.create(
                organization=self.a, name="X", report="INVENTORY", frequency="DAILY"
            ),
            "members": make_member(make_user("carl"), self.a, OrgRole.VIEWER),
            "invitations": Invitation.objects.create(
                organization=self.a, email="x@lush.test", role="VIEWER", invited_by=user,
                expires_at="2026-12-01T10:00:00Z",
            ),
            "legal-change-requests": LegalChangeRequest.objects.create(
                organization=self.a, kind="IDENTITY", reason="x", requested_by=user
            ),
            "audit-logs": AuditLog.append(
                action="x", target_ref="SKU-A", actor_id=user.pk, warehouse_id=wa.pk, organization=self.a
            ),
        }


class CrossOrganizationTests(IsolationTestCase):
    def test_every_route_hides_other_org_objects(self):
        rows = self.rows_of_a()
        self.login(self.b, OrgRole.ADMINISTRATOR)
        seen = set()
        for path in api_routes():
            parts = path.split("/")  # ["", "api", "<recurso>", "<uuid>"?]
            # Las de sesión no llevan cabecera y los ajustes son un singleton de la organización activa.
            # El backoffice (/api/backoffice/) es del staff y ve todas las organizaciones a propósito:
            # sus permisos se prueban en staff/tests.
            if parts[2] in ("schema", "organizations", "me", "my-invitations", "organization-settings", "dashboard",
                            "reports", "plan", "backoffice"):
                continue
            seen.add(parts[2])
            # Acciones anidadas (p. ej. almacenes de un miembro) y de colección (entradas y salidas, solo POST).
            if len(parts) > 4 or parts[3:] in (["entries"], ["exits"], ["picking-waves"], ["fefo"]):
                continue
            row = rows[parts[2]]  # un KeyError aquí es un recurso nuevo sin fila de prueba
            with self.subTest(path=path):
                if len(parts) == 4:
                    detail = f"/api/{parts[2]}/{row.uuid}"
                    view = resolve(detail).func.cls
                    # Los de solo lectura rechazan la escritura con 405 antes de buscar el objeto;
                    # los editables la buscan en la organización activa y no la encuentran (404).
                    handler = {"get": "retrieve", "patch": "partial_update", "delete": "destroy"}
                    for method in ("get", "patch", "delete"):
                        response = getattr(self.client, method)(detail)
                        writable = (
                            method == "get"
                            or view.write_role is not None
                            and method in view.http_method_names and hasattr(view, handler[method])
                        )
                        self.assertEqual(response.status_code, 404 if writable else 405, method)
                else:
                    listing = self.client.get(path)
                    self.assertEqual(listing.status_code, 200)
                    self.assertNotIn(str(row.uuid), listing.content.decode())
        self.assertEqual(seen, set(rows))

    def test_detail_get_succeeds_for_members_invitations_and_legal_requests(self):
        rows = self.rows_of_a()
        self.login(self.a, OrgRole.ADMINISTRATOR)
        for resource in ("members", "invitations", "legal-change-requests"):
            with self.subTest(resource=resource):
                response = self.client.get(f"/api/{resource}/{rows[resource].uuid}")
                self.assertEqual(response.status_code, 200, response.content)
                self.assertEqual(response.json()["uuid"], str(rows[resource].uuid))

    def test_nested_actions_with_uuids_of_another_org_are_404_and_change_nothing(self):
        rows = self.rows_of_a()
        self.login(self.b, OrgRole.ADMINISTRATOR)
        member_a, invitation_a, wa = rows["members"], rows["invitations"], self.wa
        member_b = Membership.objects.get(user=self.user, organization=self.b)
        calls = (
            ("put", f"/api/members/{member_a.uuid}/warehouses/{wa.uuid}", {"role": "VIEWER"}),
            ("put", f"/api/members/{member_b.uuid}/warehouses/{wa.uuid}", {"role": "VIEWER"}),
            ("post", f"/api/invitations/{invitation_a.uuid}/revoke", None),
            ("post", f"/api/invitations/{invitation_a.uuid}/resend", None),
        )
        for method, path, body in calls:
            with self.subTest(path=path):
                self.assertEqual(getattr(self.client, method)(path, body, format="json").status_code, 404)
        # Una invitación de otro correo tampoco se acepta desde la sesión (sin cabecera).
        self.client.credentials()
        self.assertEqual(self.client.post(f"/api/my-invitations/{invitation_a.uuid}/accept").status_code, 404)
        self.assertEqual(self.client.post(f"/api/my-invitations/{invitation_a.uuid}/reject").status_code, 404)
        invitation_a.refresh_from_db()
        self.assertEqual(invitation_a.status, "PENDING")
        self.assertFalse(WarehouseAccess.objects.exists())
        self.assertFalse(Membership.objects.filter(user=self.user, organization=self.a).exists())

    def test_relation_to_other_org_uuid_is_400(self):
        rows = self.rows_of_a()
        self.login(self.b, OrgRole.ADMINISTRATOR)
        product_b = make_product("SKU-B", self.b)
        order_b = Order.objects.create(
            warehouse=self.wb, code="O-B", cutoff_at="2026-12-01T10:00:00Z", destination_address="Street 1"
        )
        cases = (
            ("/api/products", {"sku": "X", "name": "X", "category": str(rows["categories"].uuid)}, "category"),
            ("/api/stock-policies", {
                "product": str(product_b.uuid), "warehouse": str(self.wa.uuid), "min_qty": "1", "max_qty": "2",
            }, "warehouse"),
            ("/api/order-lines", {
                "order": str(order_b.uuid), "product": str(rows["products"].uuid), "quantity": "1",
            }, "product"),
            ("/api/locations", {
                "zone": str(rows["zones"].uuid), "code": "C", "max_weight_kg": "1", "volume_m3": "1",
            }, "zone"),
        )
        for path, body, field in cases:
            with self.subTest(path=path):
                response = self.client.post(path, body, format="json")
                self.assertEqual(response.status_code, 400, response.content)
                self.assertIn(field, response.json())

    def test_member_of_two_orgs_cannot_mix_them(self):
        product_a = make_product("SKU-A", self.a)
        make_product("SKU-B", self.b)
        self.login(self.a, OrgRole.ADMINISTRATOR)
        make_member(self.user, self.b, OrgRole.ADMINISTRATOR)
        skus = lambda: [p["sku"] for p in self.client.get("/api/products").json()["results"]]  # noqa: E731
        self.assertEqual(skus(), ["SKU-A"])
        as_org(self.client, self.b)
        self.assertEqual(skus(), ["SKU-B"])
        self.assertEqual(self.client.patch(f"/api/products/{product_a.uuid}", {"name": "n"}).status_code, 404)
        created = self.client.post("/api/products", {"sku": "SKU-N", "name": "N"}, format="json")
        self.assertEqual(created.status_code, 201)
        self.assertEqual(Product.objects.filter(organization=self.b).count(), 2)
        self.assertEqual(Product.objects.filter(organization=self.a).count(), 1)

    def test_same_sku_in_two_orgs_ok_and_repeated_in_one_is_400(self):
        make_product("SKU-1", self.a)
        self.login(self.b, OrgRole.ADMINISTRATOR)
        body = {"sku": "SKU-1", "name": "Water"}
        self.assertEqual(self.client.post("/api/products", body, format="json").status_code, 201)
        response = self.client.post("/api/products", body, format="json")
        self.assertEqual((response.status_code, "sku" in response.json()), (400, True))


class SingleWarehouseOperatorTests(IsolationTestCase):
    """Un OPERATOR con acceso solo a W1 no ve nada del almacén W2 de la misma organización (`self.wa`)."""

    WAREHOUSE_SCOPED = {
        "warehouses", "zones", "locations", "stock-items", "stock-movements", "stock-adjustments", "orders",
        "order-lines", "alerts", "audit-logs", "receptions", "docks", "cycle-counts", "transfers", "lot-assignments",
    }

    def test_every_warehouse_route_hides_the_other_warehouse(self):
        rows = self.rows_of_a()  # todo en W2; el transfer va de W2 a otro almacén (W3)
        w1 = make_warehouse("W1", self.a)
        self.login(self.a, OrgRole.OPERATOR, {w1: WarehouseRole.OPERATOR})
        seen = set()
        for path in api_routes():
            parts = path.split("/")
            if parts[2] not in self.WAREHOUSE_SCOPED or len(parts) > 4:
                continue
            seen.add(parts[2])
            row = rows[parts[2]]
            with self.subTest(path=path):
                if len(parts) == 4:
                    self.assertEqual(self.client.get(f"/api/{parts[2]}/{row.uuid}").status_code, 404)
                else:
                    listing = self.client.get(path)
                    self.assertEqual(listing.status_code, 200)
                    self.assertNotIn(str(row.uuid), listing.content.decode())
        self.assertEqual(seen, self.WAREHOUSE_SCOPED)

    def test_movements_cannot_target_the_other_warehouse(self):
        rows = self.rows_of_a()
        w1 = make_warehouse("W1", self.a)
        self.login(self.a, OrgRole.OPERATOR, {w1: WarehouseRole.OPERATOR})
        body = {"sku": "SKU-A", "quantity": "1"}
        entry = {**body, "warehouse": str(w1.uuid), "location": str(rows["locations"].uuid)}
        exit_w2 = {**body, "warehouse": str(self.wa.uuid)}
        for path, data in (("entries", entry), ("exits", exit_w2)):
            with self.subTest(path=path):
                response = self.client.post(f"/api/stock-movements/{path}", data, format="json")
                self.assertEqual(response.status_code, 400, response.content)
        self.assertEqual(StockItem.objects.get().on_hand, Decimal("5"))


class ConstraintMessageTests(IsolationTestCase):
    def test_repeated_sku_message_has_no_constraint_name(self):
        make_product("SKU-1", self.a)
        self.login(self.a, OrgRole.ADMINISTRATOR)
        response = self.client.post("/api/products", {"sku": "sku-1", "name": "X"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"sku": ["Ya existe un producto con este SKU en la organización."]})

    def test_negative_unit_cost_is_reported_on_unit_cost(self):
        self.login(self.a, OrgRole.ADMINISTRATOR)
        response = self.client.post("/api/products", {"sku": "S", "name": "X", "unit_cost": "-1"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertEqual(response.json(), {"unit_cost": ["El coste unitario no puede ser negativo."]})

    def test_related_field_without_access_is_empty(self):
        from common.api import UuidRelatedField

        category = Category.objects.create(organization=self.a, name="Cat")

        class Probe(serializers.Serializer):
            category = UuidRelatedField(queryset=Category.objects.all())

        field = Probe(context={}).fields["category"]
        self.assertFalse(field.get_queryset().filter(pk=category.pk).exists())


class RoleTests(IsolationTestCase):
    def test_patch_moving_to_viewer_only_warehouse_is_403_and_not_saved(self):
        w2 = make_warehouse("WA2", self.a)
        self.login(self.a, OrgRole.MANAGER, {self.wa: WarehouseRole.MANAGER, w2: WarehouseRole.VIEWER})
        zone = Zone.objects.create(warehouse=self.wa, zone_type="STORAGE", name="Other")
        response = self.client.patch(f"/api/zones/{zone.uuid}", {"warehouse": str(w2.uuid)}, format="json")
        self.assertEqual(response.status_code, 403)
        zone.refresh_from_db()
        self.assertEqual(zone.warehouse, self.wa)

    def test_viewer_cannot_write_and_operator_cannot_edit_layout(self):
        self.login(self.a, OrgRole.VIEWER)
        self.assertEqual(self.client.post("/api/categories", {"name": "C"}, format="json").status_code, 403)
        self.assertEqual(self.client.get("/api/categories").status_code, 200)

        user = make_user("op")
        make_member(user, self.a, OrgRole.OPERATOR, {self.wa: WarehouseRole.OPERATOR})
        self.client.force_login(user)
        order = {
            "warehouse": str(self.wa.uuid), "code": "O-1", "cutoff_at": "2026-12-01T10:00:00Z",
            "destination_address": "Street 1",
        }
        self.assertEqual(self.client.post("/api/orders", order, format="json").status_code, 201)
        zone = {"warehouse": str(self.wa.uuid), "zone_type": "COLD", "name": "Fridge"}
        self.assertEqual(self.client.post("/api/zones", zone, format="json").status_code, 403)
        self.assertEqual(
            self.client.patch(f"/api/warehouses/{self.wa.uuid}", {"name": "n"}, format="json").status_code, 403
        )
        self.assertFalse(Zone.objects.filter(name="Fridge").exists())

    def test_warehouse_without_access_is_invisible_but_admin_sees_all(self):
        w2 = make_warehouse("WA2", self.a)
        self.login(self.a, OrgRole.OPERATOR, {self.wa: WarehouseRole.OPERATOR})
        codes = lambda: sorted(w["code"] for w in self.client.get("/api/warehouses").json()["results"])  # noqa: E731
        self.assertEqual(codes(), ["WA"])
        self.assertEqual(self.client.get(f"/api/warehouses/{w2.uuid}").status_code, 404)

        admin = make_user("root")
        make_member(admin, self.a, OrgRole.ADMINISTRATOR)
        self.client.force_login(admin)
        self.assertEqual(codes(), ["WA", "WA2"])


class RouteCoverageTests(APITestCase):
    def test_every_api_viewset_is_org_scoped_or_allowlisted(self):
        # Rutas que funcionan sin la cabecera X-Organization: el esquema y la sesión, que tratan de la
        # persona y no de una organización (elegir, crear y aceptar invitaciones a una). El backoffice
        # es solo del staff y global (staff/tests).
        allowlist = {"schema", "organizations", "me", "my-invitations", "backoffice"}

        def leaves(patterns, prefix=""):
            for pattern in patterns:
                route = prefix + str(pattern.pattern).replace("^", "")
                if hasattr(pattern, "url_patterns"):
                    yield from leaves(pattern.url_patterns, route)
                else:
                    yield route, pattern.callback

        checked = 0
        for route, callback in leaves(get_resolver().url_patterns):
            if not route.startswith("api/") or route.split("/")[1].rstrip("$") in allowlist:
                continue
            cls = getattr(callback, "cls", None) or getattr(callback, "view_class", None)
            with self.subTest(route=route):
                self.assertTrue(
                    issubclass(cls, OrgScopedMixin) or OrganizationMember in cls.permission_classes
                )
            checked += 1
        self.assertGreater(checked, 20)
