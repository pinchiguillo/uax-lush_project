import json
import tempfile
from datetime import timedelta
from decimal import Decimal
from unittest import mock

from django.core.files.storage import default_storage
from django.db import connection
from django.test import override_settings, skipUnlessDBFeature
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APITestCase

from audit.models import AuditLog
from common.testing import make_location, make_member, make_organization, make_product, make_user, make_warehouse
from inventory.models import StockItem
from organizations.models import Invitation, OrganizationSettings, OrgRole, WarehouseAccess, WarehouseRole
from staff.models import OrganizationAccount, OrganizationNote
from warehouses.models import Warehouse

from .utils import make_staff

BASE = "/api/backoffice/organizations"


def org_with(name="Acme", warehouses=0, people=0, **account):
    org = make_organization(name)
    for n in range(warehouses):
        make_warehouse(f"{name[:3].upper()}{n}", organization=org)
    for n in range(people):
        make_member(make_user(f"{name}-p{n}"), org, OrgRole.OPERATOR)
    if account:
        OrganizationAccount.objects.filter(pk=org.pk).update(**account)
    return org


class OrganizationTestCase(APITestCase):
    role = "admin"

    def setUp(self):
        self.staff = make_staff(self.role, first_name="Irene", last_name="Campos")
        self.client.force_login(self.staff)

    def actions(self):
        return list(AuditLog.objects.order_by("seq").values_list("action", "target_ref", "reason"))

    def as_role(self, role):
        self.client.force_login(make_staff(role, username=f"other-{role}"))


class AccountTests(OrganizationTestCase):
    def test_a_code_taken_meanwhile_is_retried_without_breaking_the_creation(self):
        make_organization("A")  # ORG-0001
        with mock.patch.object(OrganizationAccount, "next_code", side_effect=["ORG-0001", "ORG-0002"]):
            org = make_organization("B")
        self.assertEqual(OrganizationAccount.objects.get(pk=org.pk).code, "ORG-0002")
        self.assertEqual(OrganizationAccount.objects.count(), 2)  # la transacción sigue usable

    def test_codes_keep_counting_past_four_digits(self):
        OrganizationAccount.objects.filter(pk=make_organization("A").pk).update(code="ORG-9999")
        self.assertEqual(make_organization("B").account.code, "ORG-10000")
        self.assertEqual(make_organization("C").account.code, "ORG-10001")

    def test_every_new_organization_opens_a_trial_account_with_the_next_code(self):
        first, second = make_organization("A"), make_organization("B")
        self.assertEqual([first.account.code, second.account.code], ["ORG-0001", "ORG-0002"])
        self.assertEqual((first.account.plan, first.account.status), ("BASIC", "TRIAL"))
        self.assertIsNotNone(first.account.trial_ends_on)


class ListTests(OrganizationTestCase):
    def test_staff_sees_every_organization_with_its_plan_usage(self):
        # Sin X-Organization y sin ser miembro de ninguna: el backoffice no filtra por organización.
        org_with("Acme", warehouses=1, people=2)
        org_with("Bravo")
        rows = self.client.get(BASE).json()["results"]
        self.assertEqual([r["name"] for r in rows], ["Acme", "Bravo"])
        self.assertEqual(rows[0]["usage"], {"warehouses": 1, "max_warehouses": 1, "people": 2, "max_people": 5})
        self.assertIsNone(rows[0]["transfer"])

    def test_filters_by_status_plan_near_limit_and_text(self):
        org_with("Acme", people=5)  # 5 de 5 personas: cerca del límite
        org_with("Bravo", plan="PROFESSIONAL", status="ACTIVE")
        bravo_settings = OrganizationSettings.objects.create(organization=make_organization("Charlie"), tax_id="B12345678")
        names = lambda query: [r["name"] for r in self.client.get(f"{BASE}?{query}").json()["results"]]  # noqa: E731
        self.assertEqual(names("near_limit=true"), ["Acme"])
        self.assertEqual(names("status=ACTIVE"), ["Bravo"])
        self.assertEqual(names("plan=PROFESSIONAL"), ["Bravo"])
        self.assertEqual(names("q=b1234"), [bravo_settings.organization.name])
        self.assertEqual(names("q=org-0002"), ["Bravo"])

    def test_filters_by_province_and_manager_and_near_limit_needs_a_limit_above_one(self):
        manager = make_staff("support", username="sara")
        org_with("Uno", warehouses=1, account_manager=manager)  # 1 de 1 almacén: el límite 1 no cuenta
        OrganizationSettings.objects.create(organization=make_organization("Sevilla SL"), province="Sevilla")
        names = lambda query: [r["name"] for r in self.client.get(f"{BASE}?{query}").json()["results"]]  # noqa: E731
        self.assertEqual(names("near_limit=true"), [])
        self.assertEqual(names("province=Sevilla"), ["Sevilla SL"])
        self.assertEqual(names(f"account_manager={manager.uuid}"), ["Uno"])

    def test_the_list_is_ordered_by_last_access_by_default_and_on_request(self):
        acme, bravo = org_with("Acme", people=1), org_with("Bravo", people=1)
        org_with("Charlie")
        acme.memberships.update(last_access_at=timezone.now() - timedelta(days=2))
        bravo.memberships.update(last_access_at=timezone.now())
        names = lambda query="": [r["name"] for r in self.client.get(f"{BASE}?{query}").json()["results"]]  # noqa: E731
        self.assertEqual(names(), ["Bravo", "Acme", "Charlie"])  # sin accesos, al final
        self.assertEqual(names("ordering=name"), ["Acme", "Bravo", "Charlie"])
        self.assertEqual(names("ordering=last_access_at"), ["Acme", "Bravo", "Charlie"])
        for query in ("ordering=pk", "q=a%00b", "province=%00"):
            with self.subTest(query=query):
                self.assertEqual(self.client.get(f"{BASE}?{query}").status_code, 400)

    def test_a_malformed_uuid_in_a_filter_is_a_400(self):
        response = self.client.get(f"{BASE}?account_manager=not-a-uuid")
        self.assertEqual((response.status_code, list(response.json())), (400, ["account_manager"]))

    def test_an_unknown_or_malformed_organization_is_a_404(self):
        for value in ("not-a-uuid", "6f1c1c7e-2b7b-4c55-9a43-6a8ff9b0a3c1"):
            with self.subTest(value=value):
                self.assertEqual(self.client.get(f"{BASE}/{value}").status_code, 404)

    def test_the_detail_has_members_and_warehouses(self):
        org = org_with("Acme", warehouses=1, people=1)
        body = self.client.get(f"{BASE}/{org.uuid}").json()
        self.assertEqual([m["role"] for m in body["members"]], ["OPERATOR"])
        self.assertEqual([(w["code"], w["locations"]) for w in body["warehouses"]], [("ACM0", 0)])

    def test_the_detail_has_the_occupancy_of_each_warehouse(self):
        org = org_with("Acme")
        warehouse = make_warehouse("WA", organization=org)
        full, empty = make_location(warehouse, "WA-1"), make_location(warehouse, "WA-2")
        make_location(warehouse, "WA-3"), make_location(warehouse, "WA-4")
        StockItem.objects.create(location=full, product=make_product("SKU-1", organization=org), on_hand=Decimal("2"))
        StockItem.objects.create(location=empty, product=make_product("SKU-2", organization=org), on_hand=Decimal("0"))
        row = self.client.get(f"{BASE}/{org.uuid}").json()["warehouses"][0]
        self.assertEqual((row["locations"], row["occupied_locations"], row["occupancy_pct"], row["occupancy_warning_pct"]),
                         (4, 1, 25.0, 85))


class CreateTests(OrganizationTestCase):
    def body(self, **change):
        return {"name": "  Nueva   SL ", "cif": "b 1234567 8", "province": "Madrid", "plan": "PROFESSIONAL",
                "start": "ACTIVE", "account_manager": str(self.staff.uuid), "admin_email": "Ana@Nueva.es", **change}

    def test_admin_creates_the_organization_its_account_and_the_admin_invitation(self):
        from django.core import mail

        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(BASE, self.body(), format="json")
        self.captured_mail = mail.outbox
        self.assertEqual(response.status_code, 201, response.content)
        body = response.json()
        self.assertEqual((body["name"], body["plan"], body["status"], body["trial_ends_on"]),
                         ("Nueva SL", "PROFESSIONAL", "ACTIVE", None))
        self.assertEqual(body["account_manager"]["name"], "Irene Campos")
        self.assertEqual((body["settings"]["tax_id"], body["settings"]["province"]), ("B12345678", "Madrid"))
        invitation = Invitation.objects.get()
        self.assertEqual((invitation.email, invitation.role, invitation.invited_by), ("ana@nueva.es", "ADMINISTRATOR", self.staff))
        self.assertEqual([a[0] for a in self.actions()], ["invitation.create", "account.organization_created"])
        self.assertEqual(str(AuditLog.objects.last().organization.uuid), body["uuid"])
        self.assertEqual(len(self.captured_mail), 1)

    def test_each_field_is_validated(self):
        OrganizationSettings.objects.create(organization=make_organization("Old"), tax_id="B12345678")
        cases = {
            "name": "  ", "cif": "123", "province": "Narnia", "plan": "GOLD", "start": "SUSPENDED",
            "account_manager": str(make_user("cliente").uuid), "admin_email": "no-email",
        }
        # Dígitos de otro alfabeto y un correo más largo que la columna: 400 y no un CIF colado o un 500.
        cases_more = {"cif": "B١٢٣٤٥٦٧8", "admin_email": f"{'a' * 64}@{'b' * 63}.{'c' * 63}.{'d' * 63}.es"}
        for field, value in cases_more.items():
            with self.subTest(field=field, value=value[:20]):
                response = self.client.post(BASE, self.body(**{field: value}), format="json")
                self.assertEqual(response.status_code, 400)
                self.assertIn(field, response.json())
        for field, value in cases.items():
            with self.subTest(field=field):
                response = self.client.post(BASE, self.body(**{field: value}), format="json")
                self.assertEqual(response.status_code, 400)
                self.assertIn(field, response.json())
        duplicate = self.client.post(BASE, self.body(), format="json")
        self.assertEqual((duplicate.status_code, list(duplicate.json())), (400, ["cif"]))
        self.assertEqual(AuditLog.objects.count(), 0)

    def test_only_admin_creates(self):
        for role in ("support", "billing"):
            with self.subTest(role=role):
                self.as_role(role)
                self.assertEqual(self.client.post(BASE, self.body(), format="json").status_code, 403)


class PlanTests(OrganizationTestCase):
    role = "billing"

    def test_billing_changes_the_plan_with_a_reason_that_stays_in_the_audit(self):
        org = org_with("Acme")
        response = self.client.post(f"{BASE}/{org.uuid}/plan", {"plan": "ENTERPRISE", "reason": "SOP-0042"}, format="json")
        self.assertEqual((response.status_code, response.json()["usage"]["max_warehouses"]), (200, 10))
        self.assertEqual(self.actions(), [("plan.changed", "BASIC>ENTERPRISE", "SOP-0042")])
        self.assertIsNone(AuditLog.first_broken())

    def test_the_same_plan_a_plan_below_the_usage_or_no_reason_is_a_400(self):
        org = org_with("Acme", warehouses=2, people=6, plan="PROFESSIONAL")
        for body, field in (({"plan": "PROFESSIONAL", "reason": "x"}, "plan"),
                            ({"plan": "BASIC", "reason": "x"}, "plan"),
                            ({"plan": "ENTERPRISE", "reason": " "}, "reason")):
            with self.subTest(body=body):
                response = self.client.post(f"{BASE}/{org.uuid}/plan", body, format="json")
                self.assertEqual(response.status_code, 400)
                self.assertIn(field, response.json())
        self.assertIn("El plan elegido no cubre el uso actual: la organización usa 2 almacenes y este plan permite 1",
                      self.client.post(f"{BASE}/{org.uuid}/plan", {"plan": "BASIC", "reason": "x"}, format="json").json()["plan"][0])

    def test_support_cannot_change_the_plan(self):
        org = org_with("Acme")
        self.as_role("support")
        response = self.client.post(f"{BASE}/{org.uuid}/plan", {"plan": "ENTERPRISE", "reason": "x"}, format="json")
        self.assertEqual(response.status_code, 403)

    def test_if_the_audit_fails_the_plan_does_not_change(self):
        org = org_with("Acme")
        with mock.patch.object(AuditLog, "append", side_effect=RuntimeError("audit down")), \
                self.assertRaises(RuntimeError):
            self.client.post(f"{BASE}/{org.uuid}/plan", {"plan": "ENTERPRISE", "reason": "x"}, format="json")
        self.assertEqual(OrganizationAccount.objects.get(pk=org.pk).plan, "BASIC")


class LockingTests(OrganizationTestCase):
    """Las acciones sobre la cuenta bloquean antes la organización, como las altas limitadas por el plan
    en la app: así una bajada de plan y un alta se esperan (#92)."""

    # SQLite (la primera pasada de make tests) no tiene FOR UPDATE: solo se comprueba en Postgres.
    @skipUnlessDBFeature("has_select_for_update_of", "has_select_for_no_key_update")
    def test_each_account_action_locks_the_organization_first_with_no_key_update(self):
        org = org_with("Acme")
        writes = [("post", "plan", {"plan": "ENTERPRISE", "reason": "x"}), ("put", "billing-details", {}),
                  ("post", "owner-transfer", {}), ("post", "suspend", {})]
        for method, action, body in writes:
            with self.subTest(action=action), CaptureQueriesContext(connection) as queries:
                getattr(self.client, method)(f"{BASE}/{org.uuid}/{action}", body, format="json")
            sql = [q["sql"] for q in queries]
            org_lock = next((i for i, s in enumerate(sql)
                             if 'FROM "organizations_organization"' in s and "FOR NO KEY UPDATE" in s), None)
            account_lock = next((i for i, s in enumerate(sql) if 'FROM "staff_organizationaccount"' in s
                                 and "FOR UPDATE" in s and "NO KEY" not in s), None)
            self.assertIsNotNone(org_lock, "la organización no se bloquea con FOR NO KEY UPDATE")
            self.assertIsNotNone(account_lock, "la cuenta no se bloquea")
            self.assertLess(org_lock, account_lock)

    def test_an_unknown_organization_is_still_a_404(self):
        self.assertEqual(self.client.post(f"{BASE}/6f1c1c7e-2b7b-4c55-9a43-6a8ff9b0a3c1/suspend",
                                          {"reason": "x"}, format="json").status_code, 404)


class BillingDetailsTests(OrganizationTestCase):
    role = "billing"

    def body(self, version, **change):
        return {"legal_name": "Acme  SL", "tax_id": "b12345678", "fiscal_address": "Calle 1", "postal_code": "28001",
                "city": "Madrid", "province": "Madrid", "billing_email": "Pagos@Acme.es", "payment_method": "SEPA",
                "version": version, **change}

    def test_billing_updates_the_settings_of_the_app_and_bumps_their_version(self):
        org = org_with("Acme")
        OrganizationSettings.objects.create(organization=org)
        url = f"{BASE}/{org.uuid}/billing-details"
        body = self.client.put(url, self.body(1), format="json").json()
        self.assertEqual((body["settings"]["legal_name"], body["settings"]["tax_id"], body["settings"]["version"]),
                         ("Acme SL", "B12345678", 2))
        self.assertEqual(body["payment_method"], "SEPA")
        OrganizationSettings.objects.update(privacy_email="dpo@acme.es")
        self.client.put(url, self.body(2), format="json")  # sin privacy_email: se conserva
        self.assertEqual(OrganizationSettings.objects.get().privacy_email, "dpo@acme.es")
        # Sin cambios no hay versión nueva ni auditoría.
        self.client.put(url, self.body(2), format="json")
        self.assertEqual(self.actions(), [("account.billing_details_updated", "ORG-0001", "")])
        self.assertEqual(OrganizationSettings.objects.get().version, 2)

    def test_the_cif_is_checked_on_its_field_and_cannot_repeat_another_organization(self):
        org = org_with("Acme")
        OrganizationSettings.objects.create(organization=org)
        OrganizationSettings.objects.create(organization=make_organization("Other"), tax_id="B12345678")
        url = f"{BASE}/{org.uuid}/billing-details"
        for tax_id in ("123", "B12345678"):
            with self.subTest(tax_id=tax_id):
                response = self.client.put(url, self.body(1, tax_id=tax_id), format="json")
                self.assertEqual((response.status_code, list(response.json())), (400, ["tax_id"]))

    def test_a_stale_version_is_a_409_and_bad_fields_a_400(self):
        org = org_with("Acme")
        OrganizationSettings.objects.create(organization=org, version=3)
        url = f"{BASE}/{org.uuid}/billing-details"
        self.assertEqual(self.client.put(url, self.body(2), format="json").status_code, 409)
        response = self.client.put(url, self.body(3, postal_code="123", tax_id="", province="Narnia"), format="json")
        self.assertEqual((response.status_code, set(response.json())), (400, {"postal_code", "tax_id", "province"}))
        self.assertEqual(AuditLog.objects.count(), 0)


class OwnerTransferTests(OrganizationTestCase):
    def test_admin_requests_and_cancels_a_transfer(self):
        org = org_with("Acme", account_manager=self.staff)
        target = make_staff("support", username="sara", email="sara@estiba.es")
        url = f"{BASE}/{org.uuid}/owner-transfer"
        response = self.client.post(url, {"account_manager": str(target.uuid), "reason": "vacaciones"}, format="json")
        self.assertEqual(response.json()["transfer"]["to"]["email"], "sara@estiba.es")
        self.assertEqual(self.client.post(url, {"account_manager": str(target.uuid), "reason": "x"}, format="json").status_code, 409)
        self.assertIsNone(self.client.delete(url).json()["transfer"])
        self.assertEqual(self.client.delete(url).status_code, 409)
        self.assertEqual([a[0] for a in self.actions()],
                         ["account.owner_transfer_requested", "account.owner_transfer_cancelled"])

    def test_the_reason_is_optional_as_in_the_frontend(self):
        org = org_with("Acme", account_manager=self.staff)
        target = make_staff("support", username="sara")
        response = self.client.post(f"{BASE}/{org.uuid}/owner-transfer", {"account_manager": str(target.uuid)},
                                    format="json")
        self.assertEqual((response.status_code, response.json()["transfer"]["reason"]), (200, ""))

    def test_the_current_manager_or_a_non_staff_is_a_400(self):
        org = org_with("Acme", account_manager=self.staff)
        url = f"{BASE}/{org.uuid}/owner-transfer"
        for manager in (self.staff, make_user("cliente")):
            with self.subTest(manager=manager.username):
                response = self.client.post(url, {"account_manager": str(manager.uuid), "reason": "x"}, format="json")
                self.assertEqual((response.status_code, list(response.json())), (400, ["account_manager"]))


class SuspendTests(OrganizationTestCase):
    role = "billing"

    def test_suspend_once_with_a_reason(self):
        org = org_with("Acme", status="ACTIVE")
        url = f"{BASE}/{org.uuid}/suspend"
        self.assertEqual(self.client.post(url, {"reason": ""}, format="json").status_code, 400)
        self.assertEqual(self.client.post(url, {"reason": "impago"}, format="json").json()["status"], "SUSPENDED")
        self.assertEqual(self.client.post(url, {"reason": "otra vez"}, format="json").status_code, 409)
        self.assertEqual(self.actions(), [("account.suspended", "ORG-0001", "impago")])


class ExportTests(OrganizationTestCase):
    def test_admin_downloads_the_organization_data_and_nothing_is_stored(self):
        org = org_with("Acme", warehouses=1, people=1)
        other = org_with("Other", warehouses=1)
        OrganizationSettings.objects.create(organization=org, tax_id="B12345678")
        OrganizationSettings.objects.create(organization=other, tax_id="B87654321")
        # Filas de Other que cuelgan de forma indirecta (zona, ubicación, acceso a almacén).
        other_warehouse = Warehouse.objects.get(organization=other)
        other_location = make_location(other_warehouse, "OTH-1")
        WarehouseAccess.objects.create(membership=make_member(make_user("ajeno"), other, OrgRole.OPERATOR),
                                       warehouse=other_warehouse, role=WarehouseRole.OPERATOR)
        with tempfile.TemporaryDirectory() as media, override_settings(MEDIA_ROOT=media):
            response = self.client.post(f"{BASE}/{org.uuid}/export")
            self.assertEqual(response.status_code, 200, response.content)
            # Nada queda en el almacenamiento de ficheros, que es de lectura pública.
            self.assertEqual(default_storage.listdir(""), ([], []))
        self.assertIn('attachment; filename="ORG-0001-', response["Content-Disposition"])
        rows = json.loads(response.content)
        models = [row["model"] for row in rows]
        self.assertTrue({"organizations.organization", "warehouses.warehouse", "organizations.membership"} <= set(models))
        settings_rows = [row for row in rows if row["model"] == "organizations.organizationsettings"]
        self.assertEqual([row["fields"]["tax_id"] for row in settings_rows], ["B12345678"])  # una vez y solo la suya
        self.assertNotIn(other.pk, [row["fields"].get("organization") for row in rows])
        exported = {(row["model"], row["pk"]) for row in rows}
        for model, pk in (("warehouses.warehouse", other_warehouse.pk), ("warehouses.location", other_location.pk),
                          ("warehouses.zone", other_location.zone_id)):
            with self.subTest(model=model):
                self.assertNotIn((model, pk), exported)
        self.assertEqual([row["model"] for row in rows].count("organizations.warehouseaccess"), 0)
        self.assertEqual(self.actions(), [("account.export_requested", "ORG-0001", "")])

    def test_only_admin_exports(self):
        org = org_with("Acme")
        self.as_role("billing")
        self.assertEqual(self.client.post(f"{BASE}/{org.uuid}/export").status_code, 403)


class NoteTests(OrganizationTestCase):
    role = "support"

    def test_any_staff_adds_and_reads_notes(self):
        org = org_with("Acme")
        url = f"{BASE}/{org.uuid}/notes"
        self.assertEqual(self.client.post(url, {"text": "  "}, format="json").status_code, 400)
        created = self.client.post(url, {"text": " Llamar el lunes "}, format="json")
        self.assertEqual((created.status_code, created.json()["text"]), (201, "Llamar el lunes"))
        self.assertEqual([n["author"]["name"] for n in self.client.get(url).json()], ["Irene Campos"])
        self.assertEqual((OrganizationNote.objects.count(), AuditLog.objects.count()), (1, 0))
