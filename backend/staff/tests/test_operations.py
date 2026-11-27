"""Facturas, panel de inicio, sesiones de soporte y auditoría del backoffice."""
from datetime import date, timedelta
from decimal import Decimal
from unittest import mock

from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APITestCase

from alerts.models import Alert
from audit.models import AuditLog
from common.testing import make_member, make_organization, make_user, make_warehouse
from organizations.models import OrgRole, WarehouseRole
from staff.models import Invoice, OrganizationAccount, SupportSession

from .utils import make_staff


def invoice(org, code, status="FAILED", next_attempt=date(2026, 12, 1)):
    return Invoice.objects.create(organization=org, code=code, issued_on=date(2026, 11, 1), amount=Decimal("49.00"),
                                  status=status, next_attempt_on=next_attempt)


class InvoiceTests(APITestCase):
    def setUp(self):
        self.client.force_login(make_staff("billing"))
        self.org = make_organization("Acme")

    def test_invoices_are_listed_and_filtered(self):
        invoice(self.org, "F-1")
        invoice(make_organization("Bravo"), "F-2", status="PAID")
        codes = lambda q="": [i["code"] for i in self.client.get(f"/api/backoffice/invoices?{q}").json()["results"]]  # noqa: E731
        self.assertEqual(sorted(codes()), ["F-1", "F-2"])
        self.assertEqual(codes("status=PAID"), ["F-2"])
        self.assertEqual(codes(f"organization={self.org.uuid}"), ["F-1"])

    def test_a_retry_is_honest_there_is_no_payment_integration(self):
        retryable, spent = invoice(self.org, "F-1"), invoice(self.org, "F-2", next_attempt=None)
        response = self.client.post(f"/api/backoffice/invoices/{retryable.uuid}/retry")
        self.assertEqual(response.status_code, 501)
        self.assertIn("no charge was made", response.json()["detail"])
        self.assertEqual(self.client.post(f"/api/backoffice/invoices/{spent.uuid}/retry").status_code, 409)
        self.assertEqual(AuditLog.objects.count(), 0)

    def test_a_malformed_organization_filter_is_a_400(self):
        self.assertEqual(self.client.get("/api/backoffice/invoices?organization=x").status_code, 400)
        for name in ("organization", "actor"):
            with self.subTest(name=name):
                self.assertEqual(self.client.get(f"/api/backoffice/audit-events?{name}=x").status_code, 400)

    def test_support_cannot_retry(self):
        self.client.force_login(make_staff("support"))
        target = invoice(self.org, "F-1")
        self.assertEqual(self.client.post(f"/api/backoffice/invoices/{target.uuid}/retry").status_code, 403)


class DashboardTests(APITestCase):
    def setUp(self):
        self.client.force_login(make_staff("support"))

    def dashboard(self):
        return self.client.get("/api/backoffice/dashboard").json()

    def test_the_dashboard_counts_the_portfolio(self):
        acme = make_organization("Acme")
        for n in range(5):
            make_member(make_user(f"p{n}"), acme, OrgRole.VIEWER)  # 5 de 5: cerca del límite
        OrganizationAccount.objects.filter(pk=make_organization("Bravo").pk).update(status="ACTIVE")
        invoice(acme, "F-1")
        body = self.dashboard()
        self.assertEqual((body["total"], body["by_status"]["TRIAL"], body["by_status"]["ACTIVE"]), (2, 1, 1))
        self.assertEqual((body["near_limit"], body["failing_invoices"]), (1, 1))
        self.assertEqual([t["name"] for t in body["trials_ending"]], ["Acme"])

    def test_the_number_of_queries_does_not_grow_with_the_organizations(self):
        make_organization("A")
        with CaptureQueriesContext(connection) as few:
            self.dashboard()
        for n in range(5):
            make_organization(f"Org{n}")
        with CaptureQueriesContext(connection) as many:
            self.dashboard()
        self.assertEqual(len(few), len(many))


class SupportSessionTests(APITestCase):
    def setUp(self):
        self.staff = make_staff("support")
        self.client.force_login(self.staff)
        self.org = make_organization("Acme")
        self.seen, self.hidden = make_warehouse("WA", self.org), make_warehouse("WB", self.org)
        self.person = make_user("lucia")
        make_member(self.person, self.org, OrgRole.OPERATOR, {self.seen: WarehouseRole.OPERATOR})
        Alert.objects.create(warehouse=self.seen, alert_type="OUT_OF_STOCK", severity="CRITICAL", target_ref="SKU-1")
        Alert.objects.create(warehouse=self.hidden, alert_type="OUT_OF_STOCK", severity="CRITICAL", target_ref="SKU-2")

    def start(self, **change):
        body = {"organization": str(self.org.uuid), "person": str(self.person.uuid), "reason": "SOP-0001 no ve stock",
                "minutes": 30, **change}
        return self.client.post("/api/backoffice/support-sessions", body, format="json")

    def test_a_session_shows_only_what_the_person_sees_and_is_audited(self):
        session = self.start().json()
        self.assertTrue(session["active"])
        view = self.client.get(f"/api/backoffice/support-sessions/{session['uuid']}/client").json()
        self.assertEqual([w["code"] for w in view["warehouses"]], ["WA"])
        self.assertEqual((view["role"], view["warehouses"][0]["role"]), ("OPERATOR", "OPERATOR"))
        self.assertEqual(view["alerts"], {"open": 1, "critical": 1})
        self.assertEqual(self.client.post(f"/api/backoffice/support-sessions/{session['uuid']}/end").status_code, 200)
        self.assertEqual(self.client.post(f"/api/backoffice/support-sessions/{session['uuid']}/end").status_code, 409)
        self.assertEqual(self.client.get(f"/api/backoffice/support-sessions/{session['uuid']}/client").status_code, 403)
        self.assertEqual(list(AuditLog.objects.order_by("seq").values_list("action", "reason")),
                         [("support.session_started", "SOP-0001 no ve stock"), ("support.session_ended", "")])

    def test_a_person_removed_from_the_organization_ends_the_view(self):
        session = self.start().json()
        self.person.memberships.all().delete()
        response = self.client.get(f"/api/backoffice/support-sessions/{session['uuid']}/client")
        self.assertEqual(response.status_code, 409)

    def test_a_session_expires(self):
        session = self.start(minutes=15).json()
        later = timezone.now() + timedelta(minutes=16)
        with mock.patch("django.utils.timezone.now", return_value=later):
            response = self.client.get(f"/api/backoffice/support-sessions/{session['uuid']}/client")
        self.assertEqual(response.status_code, 403)

    def test_bad_input_and_other_staff_sessions(self):
        for change, field in (({"minutes": 45}, "minutes"), ({"reason": ""}, "reason"),
                              ({"person": str(make_user("ajeno").uuid)}, "person")):
            with self.subTest(field=field):
                response = self.start(**change)
                self.assertEqual(response.status_code, 400)
                self.assertIn(field, response.json())
        session = self.start().json()
        self.client.force_login(make_staff("support", username="otra"))
        self.assertEqual(self.client.get(f"/api/backoffice/support-sessions/{session['uuid']}/client").status_code, 404)
        self.client.force_login(make_staff("billing"))
        self.assertEqual(self.start().status_code, 403)
        self.assertEqual(SupportSession.objects.count(), 1)


class AuditEventTests(APITestCase):
    def setUp(self):
        self.staff = make_staff("support", first_name="Irene")
        self.client.force_login(self.staff)
        self.org = make_organization("Acme")

    def test_events_carry_type_ticket_and_support_minutes_and_filter(self):
        AuditLog.append(action="plan.changed", target_ref="BASIC>ENTERPRISE", actor_id=self.staff.pk,
                        organization_id=self.org.pk, reason="sop-0042 subida")
        session = SupportSession.objects.create(staff=self.staff, organization=self.org, person=self.staff,
                                                reason="x", minutes=30, ends_at=timezone.now())
        AuditLog.append(action="support.session_started", target_ref=str(session.uuid), actor_id=self.staff.pk,
                        organization_id=self.org.pk, reason="x")
        AuditLog.append(action="warehouse.create", target_ref="WA", actor_id=make_user("cliente").pk)
        rows = self.client.get("/api/backoffice/audit-events").json()["results"]
        self.assertEqual([(r["type"], r["ticket"], r["support_minutes"]) for r in rows],
                         [(None, "", None), ("SUPPORT", "", 30), ("PLAN", "SOP-0042", None)])
        self.assertEqual(rows[2]["actor"]["name"], "Irene")
        count = lambda q: self.client.get(f"/api/backoffice/audit-events?{q}").json()["count"]  # noqa: E731
        self.assertEqual((count("type=PLAN"), count("staff=1"), count(f"organization={self.org.uuid}")), (1, 2, 2))
        self.assertEqual(count("q=subida"), 1)
        self.assertEqual(self.client.get("/api/backoffice/audit-events?since=ayer").status_code, 400)
