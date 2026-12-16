"""La API de los recursos: sesión obligatoria, uuid en vez de id, validación y solo lectura."""
import re
from decimal import Decimal
from uuid import uuid4

from django.db import IntegrityError, connection
from django.db.models import ProtectedError, RestrictedError
from django.test import SimpleTestCase
from django.test.utils import CaptureQueriesContext
from django.urls import get_resolver
from django.utils import timezone
from rest_framework.test import APIClient, APITestCase

from alerts.models import Alert
from audit.models import AuditLog
from catalog.models import Category, Product
from common.api import exception_handler
from common.testing import (
    make_location, make_lot, make_member, make_organization, make_product, make_user, make_warehouse,
)
from integrations.models import ChannelConnection
from inventory.models import MovementType, StockItem, StockMovement
from orders.models import Order, OrderStatus
from organizations.models import OrgRole
from warehouses.models import Location, Warehouse

D = Decimal


def api_routes():
    """Todas las rutas de /api/, con un uuid inventado donde la ruta lo pide."""

    def walk(patterns, prefix=""):
        for pattern in patterns:
            route = prefix + str(pattern.pattern)
            if hasattr(pattern, "url_patterns"):
                yield from walk(pattern.url_patterns, route)
            else:
                yield route

    for route in walk(get_resolver().url_patterns):
        if route.startswith("api/"):
            route = re.sub(r"\(\?P<\w*uuid>[^)]*\)", str(uuid4()), route)
            yield "/" + route.replace("^", "").replace("$", "")


class AuthenticationTests(APITestCase):
    def test_no_api_route_answers_without_a_session(self):
        paths = list(api_routes())
        # Si el recorrido no encontrara las rutas, el bucle de abajo pasaría sin comprobar nada.
        self.assertIn("/api/products", paths)
        for path in paths:
            for method in ("get", "post", "put", "patch", "delete"):
                with self.subTest(path=path, method=method):
                    response = getattr(self.client, method)(path)
                    self.assertIn(response.status_code, (401, 403))

    def test_a_logged_in_session_is_accepted(self):
        user, org = make_user(), make_organization()
        make_member(user, org, OrgRole.VIEWER)
        self.client.force_login(user)
        self.client.credentials(HTTP_X_ORGANIZATION=str(org.uuid))
        self.assertEqual(self.client.get("/api/categories").status_code, 200)

    def test_a_write_with_a_session_needs_the_csrf_token(self):
        client = APIClient(enforce_csrf_checks=True)
        client.force_login(make_user())
        response = client.post("/api/categories", {"name": "Drinks"}, format="json")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(Category.objects.exists())


class ApiTestCase(APITestCase):
    def setUp(self):
        self.org = make_organization()
        self.user = make_user()
        make_member(self.user, self.org, OrgRole.ADMINISTRATOR)
        self.client.force_login(self.user)
        self.client.credentials(HTTP_X_ORGANIZATION=str(self.org.uuid))

    def create(self, path, body):
        response = self.client.post(path, body, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        return response.json()


class ConventionTests(ApiTestCase):
    def test_a_resource_is_named_by_uuid_and_never_by_id(self):
        category = self.create("/api/categories", {"name": "Drinks"})
        product = self.create("/api/products", {"sku": "SKU-1", "name": "Water", "category": category["uuid"]})
        self.assertEqual(set(product), {"uuid", "sku", "ean", "name", "category", "supplier", "abc_class", "unit_cost", "units_per_pallet", "unit_weight_kg", "image_url"})
        self.assertEqual(product["category"], category["uuid"])
        self.assertEqual(self.client.get(f"/api/products/{product['uuid']}").json(), product)

    def test_lists_are_paginated_with_a_limit_on_the_page_size(self):
        org = make_organization()
        Category.objects.bulk_create([Category(name=f"C{n:03}", organization=org) for n in range(205)])
        page = self.client.get("/api/categories?limit=2&offset=2").json()
        self.assertEqual((page["count"], [c["name"] for c in page["results"]]), (205, ["C002", "C003"]))
        self.assertIn("offset=4", page["next"])
        self.assertEqual(len(self.client.get("/api/categories").json()["results"]), 50)
        self.assertEqual(len(self.client.get("/api/categories?limit=1000").json()["results"]), 200)

    def test_an_unknown_or_malformed_uuid_is_a_404(self):
        for value in (uuid4(), "not-a-uuid"):
            for method in ("get", "patch", "delete"):
                with self.subTest(value=value, method=method):
                    response = getattr(self.client, method)(f"/api/products/{value}")
                    self.assertEqual(response.status_code, 404)

    def test_a_relation_with_an_unknown_or_malformed_uuid_is_a_400(self):
        for value in (str(uuid4()), "not-a-uuid"):
            with self.subTest(value=value):
                body = {"sku": "SKU-1", "name": "Water", "category": value}
                response = self.client.post("/api/products", body, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertIn("category", response.json())


class CatalogApiTests(ApiTestCase):
    def test_unit_weight_must_be_positive(self):
        for weight in ("0", "-1"):
            response = self.client.post(
                "/api/products", {"sku": "S", "name": "N", "unit_weight_kg": weight}, format="json"
            )
            self.assertEqual(response.status_code, 400, weight)
            self.assertIn("unit_weight_kg", response.json())
        product = self.create("/api/products", {"sku": "S", "name": "N", "unit_weight_kg": "1.250", "units_per_pallet": 40})
        self.assertEqual((product["unit_weight_kg"], product["units_per_pallet"]), ("1.250", 40))

    def test_a_product_can_be_created_changed_and_deleted(self):
        product = self.create("/api/products", {"sku": "SKU-1", "name": "Water"})
        url = f"/api/products/{product['uuid']}"
        response = self.client.patch(url, {"name": "Sparkling water", "abc_class": "A"}, format="json")
        self.assertEqual((response.status_code, response.json()["name"], response.json()["abc_class"]),
                         (200, "Sparkling water", "A"))
        self.assertEqual(self.client.put(url, {"sku": "SKU-1", "name": "Still water"}, format="json").status_code, 200)
        self.assertEqual(self.client.delete(url).status_code, 204)
        self.assertEqual(self.client.get(url).status_code, 404)

    def test_the_sku_is_unique_ignoring_case(self):
        product = self.create("/api/products", {"sku": "ab-1", "name": "Water"})
        same = self.client.post("/api/products", {"sku": "ab-1", "name": "Other"}, format="json")
        self.assertEqual((same.status_code, "sku" in same.json()), (400, True))
        other_case = self.client.post("/api/products", {"sku": "AB-1", "name": "Other"}, format="json")
        self.assertEqual((other_case.status_code, "sku" in other_case.json()), (400, True))
        # El propio producto sí puede cambiar las mayúsculas de su SKU.
        response = self.client.patch(f"/api/products/{product['uuid']}", {"sku": "AB-1"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(Product.objects.get().sku, "AB-1")

    def test_a_repeated_name_or_code_is_reported_on_its_field(self):
        for path, field, body in (
            ("/api/warehouses", "code", {"code": "WH9", "name": "Main"}),
            ("/api/categories", "name", {"name": "Drinks"}),
            ("/api/suppliers", "name", {"name": "Acme"}),
        ):
            with self.subTest(path=path):
                self.create(path, body)
                response = self.client.post(path, body, format="json")
                self.assertEqual((response.status_code, field in response.json()), (400, True))

    def test_an_ean_must_be_made_of_digits(self):
        for n, (ean, expected) in enumerate((("12AB", 400), ("1234567", 400), ("12345678", 201), ("", 201))):
            with self.subTest(ean=ean):
                response = self.client.post(
                    "/api/products", {"sku": f"SKU-{n}", "name": "Water", "ean": ean}, format="json"
                )
                self.assertEqual(response.status_code, expected)

    def test_a_category_that_is_in_use_cannot_be_deleted(self):
        category = Category.objects.create(name="Drinks", organization=make_organization())
        make_product(category=category)
        self.assertEqual(self.client.delete(f"/api/categories/{category.uuid}").status_code, 409)
        self.assertTrue(Category.objects.filter(pk=category.pk).exists())
        unused = Category.objects.create(name="Empty", organization=make_organization())
        self.assertEqual(self.client.delete(f"/api/categories/{unused.uuid}").status_code, 204)

    def test_a_lot_code_is_unique_per_product(self):
        product, other = make_product(), make_product("SKU-2")
        make_lot(product, "L1")
        body = {"product": str(product.uuid), "lot_code": "L1"}
        self.assertEqual(self.client.post("/api/lots", body, format="json").status_code, 400)
        body = {"product": str(other.uuid), "lot_code": "L1", "expires_at": "2027-01-31"}
        self.assertEqual(self.client.post("/api/lots", body, format="json").status_code, 201)


class WarehouseApiTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.warehouse = make_warehouse()
        self.zone = self.warehouse.zones.get()

    def post_location(self, **extra):
        body = {"zone": str(self.zone.uuid), "code": "WH1-A-01", "max_weight_kg": "100", "volume_m3": "1", **extra}
        return self.client.post("/api/locations", body, format="json")

    def test_a_location_needs_a_positive_weight_and_volume(self):
        for field in ("max_weight_kg", "volume_m3"):
            with self.subTest(field=field):
                self.assertEqual(self.post_location(**{field: "0"}).status_code, 400)
        self.assertEqual(self.post_location().status_code, 201)

    def test_the_block_of_a_location_cannot_be_written_directly(self):
        created = self.post_location(status="BLOCKED", block_reason="Damaged", blocked_by=str(self.user.uuid))
        self.assertEqual(created.status_code, 201)
        body = created.json()
        self.assertEqual((body["status"], body["block_reason"], body["blocked_by"]), ("AVAILABLE", "", None))

        location = Location.objects.get()
        location.block("Damaged", self.user)
        url = f"/api/locations/{location.uuid}"
        shown = self.client.get(url).json()
        self.assertEqual((shown["status"], shown["blocked_by"]), ("BLOCKED", str(self.user.uuid)))
        self.client.patch(url, {"status": "AVAILABLE", "block_reason": ""}, format="json")
        location.refresh_from_db()
        self.assertTrue(location.is_blocked)

    def test_a_zone_name_is_unique_per_warehouse(self):
        body = {"warehouse": str(self.warehouse.uuid), "zone_type": "COLD", "name": "Storage"}
        self.assertEqual(self.client.post("/api/zones", body, format="json").status_code, 400)
        self.assertEqual(self.client.post("/api/zones", {**body, "name": "Fridge"}, format="json").status_code, 201)

    def test_a_warehouse_with_orders_cannot_be_deleted(self):
        Order.objects.create(
            warehouse=self.warehouse, code="O-1", cutoff_at=timezone.now(), destination_address="Street 1"
        )
        self.assertEqual(self.client.delete(f"/api/warehouses/{self.warehouse.uuid}").status_code, 409)
        empty = make_warehouse("WH2")
        self.assertEqual(self.client.delete(f"/api/warehouses/{empty.uuid}").status_code, 204)
        self.assertFalse(Warehouse.objects.filter(code="WH2").exists())


class InventoryApiTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.warehouse = make_warehouse()
        self.location = make_location(self.warehouse, "WH1-A-01")
        self.product = make_product()

    def test_a_stock_item_shows_what_is_available(self):
        StockItem.objects.create(location=self.location, product=self.product, on_hand=D("10"), reserved=D("3"))
        item = self.client.get("/api/stock-items").json()["results"][0]
        self.assertEqual((item["on_hand"], item["reserved"], item["available"]), ("10.000", "3.000", "7.000"))
        self.assertEqual((item["location"], item["product"], item["lot"]),
                         (str(self.location.uuid), str(self.product.uuid), None))
        # En una ubicación bloqueada no hay nada disponible.
        self.location.block("Damaged", self.user)
        self.assertEqual(self.client.get("/api/stock-items").json()["results"][0]["available"], "0.000")

    def test_a_stock_policy_needs_a_max_not_below_the_min_and_is_unique_per_pair(self):
        body = {
            "product": str(self.product.uuid), "warehouse": str(self.warehouse.uuid), "min_qty": "5", "max_qty": "1",
        }
        self.assertEqual(self.client.post("/api/stock-policies", body, format="json").status_code, 400)
        body["max_qty"] = "9"
        self.assertEqual(self.client.post("/api/stock-policies", body, format="json").status_code, 201)
        self.assertEqual(self.client.post("/api/stock-policies", body, format="json").status_code, 400)


class OrderApiTests(ApiTestCase):
    def setUp(self):
        super().setUp()
        self.warehouse = make_warehouse()
        self.body = {
            "warehouse": str(self.warehouse.uuid), "code": "O-1",
            "cutoff_at": "2026-12-01T10:00:00Z", "destination_address": "Street 1",
        }

    def test_an_order_cannot_choose_its_own_status(self):
        created = self.create("/api/orders", {**self.body, "status": "SHIPPED"})
        self.assertEqual(created["status"], "PENDING")
        self.client.patch(f"/api/orders/{created['uuid']}", {"status": "CANCELLED"}, format="json")
        self.assertEqual(Order.objects.get().status, OrderStatus.PENDING)

    def test_manual_orders_do_not_clash_but_a_webhook_delivered_twice_does(self):
        self.create("/api/orders", self.body)
        self.create("/api/orders", {**self.body, "code": "O-2", "channel": "", "external_id": ""})
        shop = {**self.body, "channel": "shopify", "external_id": "77"}
        self.create("/api/orders", {**shop, "code": "O-3"})
        self.assertEqual(self.client.post("/api/orders", {**shop, "code": "O-4"}, format="json").status_code, 400)

    def test_an_order_code_is_unique_per_warehouse(self):
        self.create("/api/orders", self.body)
        self.assertEqual(self.client.post("/api/orders", self.body, format="json").status_code, 400)
        other = make_warehouse("WH2")
        self.create("/api/orders", {**self.body, "warehouse": str(other.uuid)})

    def test_an_order_line_needs_a_positive_quantity_and_ignores_the_picking_fields(self):
        order = self.create("/api/orders", self.body)
        line = {"order": order["uuid"], "product": str(make_product().uuid)}
        empty = self.client.post("/api/order-lines", {**line, "quantity": "0"}, format="json")
        self.assertEqual(empty.status_code, 400)
        created = self.create("/api/order-lines", {**line, "quantity": "2", "picked_qty": "2", "packed": True})
        self.assertEqual((created["picked_qty"], created["packed"], created["reserved_item"]), ("0.000", False, None))


class IntegrationApiTests(ApiTestCase):
    def test_a_channel_connection_can_be_configured(self):
        body = {"kind": "ESHOP", "platform": "shopify", "secret_ref": "SHOPIFY_TOKEN", "settings": {"shop": "lush"}}
        created = self.create("/api/channel-connections", body)
        self.assertEqual((created["status"], created["settings"]), ("ACTIVE", {"shop": "lush"}))
        url = f"/api/channel-connections/{created['uuid']}"
        changed = self.client.patch(url, {"status": "REVOKED", "created_at": "2000-01-01T00:00:00Z"}, format="json")
        self.assertEqual(changed.json()["status"], "REVOKED")
        self.assertEqual(changed.json()["created_at"], created["created_at"])
        self.assertEqual(self.client.delete(url).status_code, 204)

    def test_secret_ref_is_neither_written_nor_shown_in_the_app_api(self):
        body = {"kind": "ESHOP", "platform": "shopify", "secret_ref": "SHOPIFY_TOKEN"}
        created = self.create("/api/channel-connections", body)
        self.assertNotIn("secret_ref", created)
        self.assertFalse(created["secret_configured"])
        row = ChannelConnection.objects.get(uuid=created["uuid"])
        self.assertEqual(row.secret_ref, "")
        ChannelConnection.objects.filter(pk=row.pk).update(secret_ref="CHANNEL_SECRET_FROM_STAFF")
        changed = self.client.patch(f"/api/channel-connections/{row.uuid}", {"secret_ref": "HACK", "status": "REVOKED"},
                                    format="json").json()
        # La app sabe que ya está configurado, pero no el nombre interno de la variable.
        self.assertEqual((changed["secret_configured"], "secret_ref" in changed), (True, False))
        row.refresh_from_db()
        self.assertEqual((row.secret_ref, row.status), ("CHANNEL_SECRET_FROM_STAFF", "REVOKED"))


class ReadOnlyResourceTests(ApiTestCase):
    def one_row_of_each(self):
        warehouse = make_warehouse()
        location = make_location(warehouse, "WH1-A-01")
        product = make_product()
        return {
            "stock-items": StockItem.objects.create(location=location, product=product, on_hand=D("5")),
            "stock-movements": StockMovement.objects.create(
                warehouse=warehouse, movement_type=MovementType.ENTRY, product=product, quantity=D("5"),
                actor=self.user, to_location=location,
            ),
            "alerts": Alert.objects.create(
                warehouse=warehouse, alert_type="OUT_OF_STOCK", severity="CRITICAL", target_ref="SKU-1"
            ),
            "audit-logs": AuditLog.append(
                action="stock.entry", target_ref="SKU-1", actor_id=self.user.pk, warehouse_id=warehouse.pk,
                organization=self.org,
            ),
        }

    def test_they_are_listed_and_read_by_uuid(self):
        for path, row in self.one_row_of_each().items():
            with self.subTest(path=path):
                listing = self.client.get(f"/api/{path}")
                self.assertEqual([r["uuid"] for r in listing.json()["results"]], [str(row.uuid)])
                detail = self.client.get(f"/api/{path}/{row.uuid}")
                self.assertEqual((detail.status_code, detail.json()["uuid"]), (200, str(row.uuid)))

    def test_they_cannot_be_written(self):
        for path, row in self.one_row_of_each().items():
            for method, url in (
                ("post", f"/api/{path}"),
                ("put", f"/api/{path}/{row.uuid}"),
                ("patch", f"/api/{path}/{row.uuid}"),
                ("delete", f"/api/{path}/{row.uuid}"),
            ):
                with self.subTest(path=path, method=method):
                    self.assertEqual(getattr(self.client, method)(url, {}, format="json").status_code, 405)


class QueryCountTests(ApiTestCase):
    def queries(self, path):
        with CaptureQueriesContext(connection) as captured:
            self.assertEqual(self.client.get(path).status_code, 200)
        return len(captured)

    def test_a_list_does_not_query_once_per_row(self):
        warehouse = make_warehouse()

        def add_row(n):
            product = make_product(f"SKU-{n}", category=Category.objects.create(name=f"Category {n}", organization=make_organization()))
            location = make_location(warehouse, f"WH1-A-{n:02}")
            make_lot(product, f"L{n}")
            StockItem.objects.create(location=location, product=product, on_hand=D("5"))
            StockMovement.objects.create(
                warehouse=warehouse, movement_type=MovementType.ENTRY, product=product, quantity=D("5"),
                actor=self.user, to_location=location,
            )

        paths = ("/api/products", "/api/lots", "/api/locations", "/api/stock-items", "/api/stock-movements")
        add_row(1)
        with_one_row = {path: self.queries(path) for path in paths}
        add_row(2)
        add_row(3)
        for path in paths:
            with self.subTest(path=path):
                self.assertEqual(self.queries(path), with_one_row[path])


class ExceptionHandlerTests(SimpleTestCase):
    def test_a_protected_row_or_a_clash_in_the_database_is_a_conflict(self):
        for error in (ProtectedError("x", set()), RestrictedError("x", set()), IntegrityError("x")):
            with self.subTest(error=type(error).__name__):
                self.assertEqual(exception_handler(error, {}).status_code, 409)

    def test_any_other_error_is_left_to_fail(self):
        self.assertIsNone(exception_handler(RuntimeError("boom"), {}))
