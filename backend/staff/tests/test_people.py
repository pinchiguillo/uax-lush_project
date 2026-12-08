from datetime import timedelta
from unittest import mock

from botocore.exceptions import EndpointConnectionError
from django.conf import settings
from django.core import mail
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts import cognito_admin
from accounts.models import CognitoIdentity, User
from audit.models import AuditLog
from common.testing import audit_writes, make_member, make_organization, make_user, make_warehouse
from organizations.models import Invitation, LegalChangeRequest, OrgRole, WarehouseAccess, WarehouseRole
from warehouses.models import Warehouse

from .utils import make_staff

PEOPLE = "/api/backoffice/people"


class PeopleTestCase(APITestCase):
    role = "support"

    def setUp(self):
        self.client.force_login(make_staff(self.role))
        self.acme, self.bravo = make_organization("Acme"), make_organization("Bravo")
        self.person = make_user("lucia")
        self.person.email, self.person.first_name = "lucia@acme.es", "Lucía"
        self.person.save()
        make_member(self.person, self.acme, OrgRole.MANAGER)
        make_member(self.person, self.bravo, OrgRole.VIEWER)
        CognitoIdentity.objects.create(user=self.person, issuer=settings.COGNITO["ISSUER"], sub="lucia-sub")
        patcher = mock.patch.object(cognito_admin, "_client")
        self.cognito = patcher.start().return_value
        self.addCleanup(patcher.stop)

    def post(self, action, **body):
        return self.client.post(f"{PEOPLE}/{self.person.uuid}/{action}", {"reason": "SOP-0007 lo pide", **body},
                                format="json")

    def entries(self):
        return list(AuditLog.objects.order_by("seq").values_list("action", "organization__name", "reason"))


class DirectoryTests(PeopleTestCase):
    def test_the_directory_lists_client_people_with_their_organizations(self):
        make_staff("billing", username="staff-only")  # el staff sin membresías no es una persona cliente
        rows = self.client.get(PEOPLE).json()["results"]
        self.assertEqual([r["email"] for r in rows], ["lucia@acme.es"])
        self.assertEqual([(m["organization_name"], m["role"]) for m in rows[0]["memberships"]],
                         [("Acme", "MANAGER"), ("Bravo", "VIEWER")])
        self.assertEqual(rows[0]["status"], "ACTIVE")
        self.assertEqual(self.client.get(f"{PEOPLE}?q=lucía").json()["count"], 1)
        self.assertEqual(self.client.get(f"{PEOPLE}?q=nadie").json()["count"], 0)
        self.assertEqual(self.client.get(f"{PEOPLE}?q=%00").status_code, 400)

    def test_each_membership_lists_its_warehouses_with_their_colour(self):
        warehouse = make_warehouse("WA", self.acme)
        Warehouse.objects.filter(pk=warehouse.pk).update(color_index=3)
        WarehouseAccess.objects.create(membership=self.person.memberships.get(organization=self.acme),
                                       warehouse=warehouse, role=WarehouseRole.OPERATOR)
        acme = self.client.get(PEOPLE).json()["results"][0]["memberships"][0]
        self.assertEqual(acme["warehouses"], [{"uuid": str(warehouse.uuid), "code": "WA", "color_index": 3,
                                               "role": "OPERATOR"}])

    def test_the_detail_adds_the_cognito_state_or_null_if_it_fails(self):
        self.cognito.admin_get_user.return_value = {"Enabled": True, "UserStatus": "CONFIRMED",
                                                    "UserMFASettingList": ["SOFTWARE_TOKEN_MFA"]}
        body = self.client.get(f"{PEOPLE}/{self.person.uuid}").json()
        self.assertEqual(body["cognito"], {"enabled": True, "status": "CONFIRMED", "mfa": ["SOFTWARE_TOKEN_MFA"]})
        self.cognito.admin_get_user.side_effect = EndpointConnectionError(endpoint_url="http://x")
        self.assertIsNone(self.client.get(f"{PEOPLE}/{self.person.uuid}").json()["cognito"])


class AccessActionTests(PeopleTestCase):
    def test_block_needs_the_typed_email_disables_the_account_and_audits_each_organization(self):
        self.assertEqual(self.post("unblock").status_code, 409)  # no está bloqueada
        self.assertEqual(self.post("block", email="otra@acme.es").status_code, 400)
        response = self.post("block", email=" LUCIA@acme.es ")
        self.assertEqual((response.status_code, response.json()["status"]), (200, "BLOCKED"))
        self.cognito.admin_disable_user.assert_called_once_with(UserPoolId=mock.ANY, Username="lucia-sub")
        self.assertFalse(User.objects.get(pk=self.person.pk).is_active)
        self.assertEqual(self.entries(), [("security.blocked", "Acme", "SOP-0007 lo pide"),
                                          ("security.blocked", "Bravo", "SOP-0007 lo pide")])
        self.assertEqual(self.post("block", email="lucia@acme.es").status_code, 409)
        self.assertEqual(self.post("password-reset").status_code, 409)
        self.assertEqual(self.post("unblock").json()["status"], "ACTIVE")
        self.cognito.admin_enable_user.assert_called_once_with(UserPoolId=mock.ANY, Username="lucia-sub")
        self.assertIsNone(AuditLog.first_broken())

    def test_every_organization_is_audited_with_one_pass_over_the_audit_head(self):
        # F5: la persona sube N creando organizaciones; el bucle no debe pasar N veces por la cabeza global.
        with CaptureQueriesContext(connection) as queries:
            self.assertEqual(self.post("close-sessions").status_code, 200)
        self.assertEqual(audit_writes(queries), (1, 1))
        self.assertEqual(self.entries(), [("security.sessions_closed", "Acme", "SOP-0007 lo pide"),
                                          ("security.sessions_closed", "Bravo", "SOP-0007 lo pide")])
        self.assertIsNone(AuditLog.first_broken())

    def test_if_cognito_fails_nothing_changes(self):
        self.cognito.admin_disable_user.side_effect = EndpointConnectionError(endpoint_url="http://x")
        self.assertEqual(self.post("block", email="lucia@acme.es").status_code, 503)
        self.assertTrue(User.objects.get(pk=self.person.pk).is_active)
        self.assertEqual(AuditLog.objects.count(), 0)

    def test_reset_mfa_turns_it_off_and_closes_the_sessions(self):
        self.cognito.admin_get_user.return_value = {"UserMFASettingList": ["SOFTWARE_TOKEN_MFA"]}
        self.assertEqual(self.post("reset-mfa").status_code, 200)
        off = {"Enabled": False, "PreferredMfa": False}
        self.cognito.admin_set_user_mfa_preference.assert_called_once_with(
            UserPoolId=mock.ANY, Username="lucia-sub", SoftwareTokenMfaSettings=off, SMSMfaSettings=off)
        self.cognito.admin_user_global_sign_out.assert_called_once_with(UserPoolId=mock.ANY, Username="lucia-sub")

    def test_reset_mfa_without_mfa_is_a_409_like_in_the_frontend(self):
        self.cognito.admin_get_user.return_value = {"UserMFASettingList": []}
        self.assertEqual(self.post("reset-mfa").status_code, 409)
        self.cognito.admin_user_global_sign_out.assert_not_called()
        self.assertEqual(AuditLog.objects.count(), 0)

    def test_close_sessions_and_password_reset_reach_cognito_with_a_reason(self):
        self.assertEqual(self.post("close-sessions").status_code, 200)
        self.cognito.admin_user_global_sign_out.assert_called_once_with(UserPoolId=mock.ANY, Username="lucia-sub")
        self.assertEqual(self.post("password-reset").status_code, 200)
        self.cognito.admin_reset_user_password.assert_called_once_with(UserPoolId=mock.ANY, Username="lucia-sub")
        self.assertEqual(self.post("close-sessions", reason="").status_code, 400)
        self.assertEqual([e[0] for e in self.entries()], ["security.sessions_closed"] * 2 + ["security.password_reset"] * 2)

    def test_reset_mfa_closes_the_sessions_first_and_a_later_failure_changes_nothing(self):
        self.cognito.admin_get_user.return_value = {"UserMFASettingList": ["SOFTWARE_TOKEN_MFA"]}
        calls = []
        self.cognito.admin_user_global_sign_out.side_effect = lambda **kw: calls.append("sign_out")
        self.cognito.admin_set_user_mfa_preference.side_effect = EndpointConnectionError(endpoint_url="http://x")
        self.assertEqual(self.post("reset-mfa").status_code, 503)
        self.assertEqual(calls, ["sign_out"])
        self.assertEqual(AuditLog.objects.count(), 0)

    def test_staff_accounts_are_not_managed_from_the_directory(self):
        make_staff("admin", username="lucia-staff").groups.first().user_set.add(self.person)
        self.assertEqual(self.post("close-sessions").status_code, 409)
        self.cognito.admin_user_global_sign_out.assert_not_called()

    def test_a_person_without_a_cognito_account_is_a_409(self):
        CognitoIdentity.objects.all().delete()
        self.assertEqual(self.post("close-sessions").status_code, 409)
        self.assertEqual(AuditLog.objects.count(), 0)

    def test_only_support_or_admin_act_on_access(self):
        self.client.force_login(make_staff("billing", username="cobros"))
        self.assertEqual(self.post("close-sessions").status_code, 403)
        self.cognito.admin_user_global_sign_out.assert_not_called()


class InvitationTests(PeopleTestCase):
    def test_pending_invitations_are_listed_and_resent_with_a_reason(self):
        invitation = Invitation.objects.create(organization=self.acme, email="nuevo@acme.es", role=OrgRole.VIEWER,
                                               invited_by=self.person, expires_at=timezone.now() + timedelta(days=1))
        rows = self.client.get("/api/backoffice/invitations").json()["results"]
        self.assertEqual([r["email"] for r in rows], ["nuevo@acme.es"])
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(f"/api/backoffice/invitations/{invitation.uuid}/resend",
                                        {"reason": "no le llegó"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(mail.outbox[0].to, ["nuevo@acme.es"])
        self.assertEqual(self.entries(), [("invitation.resend", "Acme", "no le llegó")])
        self.assertEqual(self.client.post(f"/api/backoffice/invitations/{invitation.uuid}/resend",
                                          {"reason": ""}, format="json").status_code, 400)


class LegalChangeTests(PeopleTestCase):
    role = "billing"

    def test_billing_approves_or_rejects_a_pending_request_once(self):
        change = LegalChangeRequest.objects.create(organization=self.acme, kind="IDENTITY", reason="nueva razón social",
                                                   requested_by=self.person)
        url = f"/api/backoffice/legal-change-requests/{change.uuid}"
        self.assertEqual(self.client.get("/api/backoffice/legal-change-requests?status=PENDING").json()["count"], 1)
        body = self.client.post(f"{url}/approve", {"reason": "documentación ok"}, format="json").json()
        self.assertEqual((body["status"], body["decision_reason"]), ("APPROVED", "documentación ok"))
        self.assertEqual(self.client.post(f"{url}/reject?status=PENDING", {"reason": "x"}, format="json").status_code, 409)
        self.assertEqual(self.entries(), [("account.legal_change_approved", "Acme", "documentación ok")])

    def test_backoffice_sees_proposed(self):
        proposed = {"legal_name": "Nueva SL", "tax_id": "B12345674"}
        LegalChangeRequest.objects.create(organization=self.acme, kind="IDENTITY", reason="x",
                                          requested_by=self.person, proposed=proposed)
        body = self.client.get("/api/backoffice/legal-change-requests").json()
        self.assertEqual(body["results"][0]["proposed"], proposed)

    def test_billing_rejects_with_its_reason(self):
        change = LegalChangeRequest.objects.create(organization=self.acme, kind="PRIVACY", reason="otro DPO",
                                                   requested_by=self.person)
        body = self.client.post(f"/api/backoffice/legal-change-requests/{change.uuid}/reject",
                                {"reason": "falta el documento"}, format="json").json()
        self.assertEqual((body["status"], body["decision_reason"]), ("REJECTED", "falta el documento"))
        self.assertEqual(self.entries(), [("account.legal_change_rejected", "Acme", "falta el documento")])

    def test_support_cannot_decide(self):
        change = LegalChangeRequest.objects.create(organization=self.acme, kind="PRIVACY", reason="x",
                                                   requested_by=self.person)
        self.client.force_login(make_staff("support", username="soporte"))
        url = f"/api/backoffice/legal-change-requests/{change.uuid}/approve"
        self.assertEqual(self.client.post(url, {"reason": "x"}, format="json").status_code, 403)
