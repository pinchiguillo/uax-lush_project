"""Aislamiento por organización y almacén de la capa genérica (cabecera X-Organization y roles)."""
from io import StringIO

from django.core.exceptions import ImproperlyConfigured
from django.core.management import call_command
from django.test import TestCase, override_settings
import yaml
from rest_framework.test import APITestCase

from alerts.models import Alert
from audit.models import AuditLog
from catalog.models import Category, Lot, Supplier
from common import tenancy
from common.testing import make_member, make_organization, make_user, make_warehouse
from integrations.models import ChannelConnection
from inventory.models import StockItem, StockMovement, StockPolicy
from orders.models import Order, OrderLine
from organizations.models import Membership, Organization, OrgRole, WarehouseAccess, WarehouseRole
from warehouses.models import Location, Warehouse, Zone

A, M, O, V = OrgRole.ADMINISTRATOR, OrgRole.MANAGER, OrgRole.OPERATOR, OrgRole.VIEWER
N = WarehouseRole


def header(org):
    return {"HTTP_X_ORGANIZATION": str(org.uuid)}


@override_settings(ROOT_URLCONF="core.tenancy_testing_urls")
class TenancyApiTests(APITestCase):
    def setUp(self):
        self.org = make_organization("Org A")
        self.other = make_organization("Org B")
        self.w1 = make_warehouse("W1", self.org)
        self.w2 = make_warehouse("W2", self.org)
        self.foreign = make_warehouse("WX", self.other)
        self.user = make_user("ana")

    def login(self, role, warehouses=None, org=None):
        make_member(self.user, org or self.org, role, warehouses)
        self.client.force_login(self.user)

    def get(self, path, org=None):
        return self.client.get(path, **header(org or self.org))

    def test_missing_bad_or_foreign_header_is_404(self):
        self.login(A)
        for extra in ({}, {"HTTP_X_ORGANIZATION": "no-es-uuid"}, header(self.other)):
            with self.subTest(extra=extra):
                response = self.client.get("/api/warehouses", **extra)
                self.assertEqual(response.status_code, 404)
                self.assertEqual(response.json(), {"detail": "No encontrado."})

    def test_unauthenticated_is_401_and_not_404(self):
        self.assertIn(self.client.get("/api/warehouses").status_code, (401, 403))

    def test_staff_without_membership_sees_404(self):
        self.user.is_staff = self.user.is_superuser = True
        self.user.save()
        self.client.force_login(self.user)
        self.assertEqual(self.get("/api/warehouses").status_code, 404)

    def test_domain_error_is_400_with_detail(self):
        self.login(A)
        response = self.client.get("/api/boom")
        self.assertEqual((response.status_code, response.json()), (400, {"detail": "no se puede"}))

    def test_lists_show_only_own_org_and_visible_warehouses(self):
        self.login(V, {self.w1: N.VIEWER})
        codes = [w["code"] for w in self.get("/api/warehouses").json()["results"]]
        self.assertEqual(codes, ["W1"])
        zones = self.get("/api/zones").json()["results"]
        self.assertEqual([z["warehouse"] for z in zones], [str(self.w1.uuid)])

    def test_administrator_sees_every_warehouse_of_the_org_only(self):
        self.login(A)
        codes = [w["code"] for w in self.get("/api/warehouses").json()["results"]]
        self.assertEqual(codes, ["W1", "W2"])

    def test_other_orgs_object_or_hidden_warehouse_is_404(self):
        self.login(V, {self.w1: N.VIEWER})
        self.assertEqual(self.get(f"/api/warehouses/{self.foreign.uuid}").status_code, 404)
        self.assertEqual(self.get(f"/api/warehouses/{self.w2.uuid}").status_code, 404)
        self.assertEqual(self.get(f"/api/warehouses/{self.w1.uuid}").status_code, 200)

    def test_the_header_of_a_second_org_does_not_open_the_first(self):
        # Miembro de las dos organizaciones: cada cabecera ve solo lo suyo.
        self.login(A)
        make_member(self.user, self.other, A)
        codes = [w["code"] for w in self.get("/api/warehouses", self.other).json()["results"]]
        self.assertEqual(codes, ["WX"])
        self.assertEqual(self.get(f"/api/warehouses/{self.w1.uuid}", self.other).status_code, 404)

    def test_effective_level_is_the_minimum_of_org_and_warehouse_role(self):
        self.login(V, {self.w1: N.MANAGER})
        body = {"warehouse": str(self.w1.uuid), "zone_type": "STORAGE", "name": "Z"}
        self.assertEqual(self.client.post("/api/zones", body, format="json", **header(self.org)).status_code, 403)

    def test_write_needs_the_role_on_the_warehouse(self):
        self.login(O, {self.w1: N.OPERATOR, self.w2: N.VIEWER})
        post = lambda w: self.client.post(  # noqa: E731
            "/api/zones", {"warehouse": str(w.uuid), "zone_type": "STORAGE", "name": "Z"},
            format="json", **header(self.org),
        )
        self.assertEqual(post(self.w1).status_code, 201)
        before = Zone.objects.count()
        self.assertEqual(post(self.w2).status_code, 403)
        # El 403 deshace el alta.
        self.assertEqual(Zone.objects.count(), before)
        self.assertEqual(post(self.foreign).status_code, 400)

    def test_an_update_cannot_move_an_object_to_a_warehouse_without_permission(self):
        self.login(O, {self.w1: N.OPERATOR, self.w2: N.VIEWER})
        zone = self.w1.zones.first()
        response = self.client.patch(
            f"/api/zones/{zone.uuid}", {"warehouse": str(self.w2.uuid), "name": "Otra"}, format="json", **header(self.org)
        )
        self.assertEqual(response.status_code, 403)
        zone.refresh_from_db()
        self.assertEqual(zone.warehouse_id, self.w1.pk)

    def test_an_update_cannot_move_an_object_out_of_a_warehouse_where_the_user_only_views(self):
        self.login(O, {self.w1: N.OPERATOR, self.w2: N.VIEWER})
        zone = self.w2.zones.first()
        response = self.client.patch(
            f"/api/zones/{zone.uuid}", {"warehouse": str(self.w1.uuid), "name": "Otra"}, format="json",
            **header(self.org),
        )
        self.assertEqual(response.status_code, 403)
        zone.refresh_from_db()
        self.assertEqual(zone.warehouse_id, self.w2.pk)

    def test_delete_checks_the_role(self):
        self.login(V, {self.w1: N.VIEWER})
        zone = self.w1.zones.first()
        self.assertEqual(self.client.delete(f"/api/zones/{zone.uuid}", **header(self.org)).status_code, 403)
        self.assertTrue(Zone.objects.filter(pk=zone.pk).exists())

    def test_a_warehouse_is_created_in_the_header_org_whatever_the_client_says(self):
        self.login(M)
        body = {"code": "NEW", "name": "Nuevo", "organization": str(self.other.uuid)}
        response = self.client.post("/api/warehouses", body, format="json", **header(self.org))
        self.assertEqual(response.status_code, 201)
        self.assertEqual(Warehouse.objects.get(code="NEW").organization, self.org)

    def test_read_only_viewset_rejects_writes(self):
        self.login(A)
        self.assertEqual(self.get("/api/ro-zones").status_code, 200)
        self.assertEqual(self.client.post("/api/ro-zones", {}, format="json", **header(self.org)).status_code, 405)

    def test_a_model_without_scope_is_a_configuration_error(self):
        with self.assertRaises(ImproperlyConfigured):
            tenancy.scoped(Organization.objects.all(), None)


class ScopeTests(TestCase):
    def setUp(self):
        self.org = make_organization("Org A")
        self.w1 = make_warehouse("W1", self.org)
        self.w2 = make_warehouse("W2", self.org)
        self.membership = make_member(make_user("ana"), self.org, V, {self.w1: N.VIEWER})
        self.access = tenancy.Access(
            self.org, self.membership, V, {self.w1.pk: N.VIEWER, self.w2.pk: N.NONE}
        )

    def test_levels(self):
        self.assertEqual(self.access.level(), 1)
        self.assertEqual(self.access.level(self.w1.pk), 1)
        self.assertEqual(self.access.level(self.w2.pk), 0)
        self.assertEqual(self.access.visible_warehouse_ids(), {self.w1.pk})
        admin = tenancy.Access(self.org, self.membership, A, {})
        self.assertEqual(admin.level(self.w2.pk), 4)
        self.assertEqual(admin.visible_warehouse_ids(), {self.w1.pk, self.w2.pk})

    def test_every_listed_model_resolves(self):
        for model in tenancy.SCOPES:
            with self.subTest(model=model.__name__):
                tenancy.scoped(model.objects.all(), self.access).count()
        for model in (Warehouse, Zone, Location, Category, Supplier, Lot, StockItem, StockPolicy, StockMovement,
                      Order, OrderLine, Alert, ChannelConnection, AuditLog, Membership, WarehouseAccess):
            self.assertIn(model, tenancy.SCOPES)

    def test_a_custom_filter_replaces_the_warehouse_filter_but_not_the_org_one(self):
        other = make_organization("Org B")
        make_warehouse("WX", other)
        tenancy.SCOPES[Warehouse] = tenancy.Scope("organization", "pk", filter=lambda qs, access: qs)
        try:
            codes = set(tenancy.scoped(Warehouse.objects.all(), self.access).values_list("code", flat=True))
        finally:
            tenancy.SCOPES[Warehouse] = tenancy.Scope("organization", "pk")
        self.assertEqual(codes, {"W1", "W2"})

    def test_rows_without_warehouse_are_visible_to_any_member(self):
        other = make_organization("Org B")
        AuditLog.append(action="x", target_ref="t", organization=self.org)
        AuditLog.append(action="x", target_ref="t", organization=self.org, warehouse_id=self.w2.pk)
        AuditLog.append(action="x", target_ref="t", warehouse_id=None, organization=other)
        found = tenancy.scoped(AuditLog.objects.all(), self.access)
        self.assertEqual(sorted(a.warehouse_id or 0 for a in found), [0])


class SchemaTests(APITestCase):
    def test_schema_validates(self):
        call_command("spectacular", "--validate", "--fail-on-warn", stdout=StringIO(), stderr=StringIO())

    def test_me_schema_describes_memberships(self):
        self.client.force_login(make_user())
        schema = self.client.get("/api/schema").content.decode()
        doc = yaml.safe_load(schema)
        me = doc["components"]["schemas"]["MeResponse"]
        self.assertEqual(
            set(me["properties"]),
            {"uuid", "username", "email", "first_name", "last_name", "auto_enter_last_organization",
             "last_organization", "memberships", "pending_invitations", "pending_invitations_total",
             "pending_invitations_has_more"},
        )
        ref = doc["paths"]["/api/me"]["get"]["responses"]["200"]["content"]["application/json"]["schema"]["$ref"]
        self.assertTrue(ref.endswith("/MeResponse"))

    def test_operations_that_always_answer_405_are_not_published(self):
        self.client.force_login(make_user())
        paths = yaml.safe_load(self.client.get("/api/schema").content.decode())["paths"]
        self.assertEqual(set(paths["/api/organizations/{uuid}"]) & {"put", "delete", "patch"}, {"patch"})
        self.assertEqual(set(paths["/api/members/{uuid}"]) & {"put", "delete", "patch"}, {"patch", "delete"})

    def test_schema_route_needs_a_session(self):
        self.assertIn(self.client.get("/api/schema").status_code, (401, 403))
        self.client.force_login(make_user())
        self.assertEqual(self.client.get("/api/schema").status_code, 200)
