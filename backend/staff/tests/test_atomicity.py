"""Cada escritura auditada del backoffice: si falla la auditoría, no queda nada del cambio."""
from datetime import timedelta
from unittest import mock

from django.utils import timezone
from rest_framework.test import APITestCase

from accounts import cognito_admin
from accounts.models import User
from audit.models import AuditLog
from common.testing import make_member, make_organization, make_user
from integrations.models import ChannelConnection
from organizations.models import Invitation, LegalChangeRequest, Organization, OrganizationSettings, OrgRole
from staff.models import OrganizationAccount, SupportSession

from .utils import make_staff

BASE = "/api/backoffice"


class AuditFailureRollsBackTests(APITestCase):
    def setUp(self):
        self.staff = make_staff("admin")
        self.other_manager = make_staff("support", username="sara")
        self.client.force_login(self.staff)
        self.org = make_organization("Acme")
        OrganizationAccount.objects.filter(pk=self.org.pk).update(account_manager=self.staff, status="ACTIVE")
        OrganizationSettings.objects.create(organization=self.org)
        self.person = make_user("lucia")
        self.person.email = "lucia@acme.es"
        self.person.save()
        make_member(self.person, self.org, OrgRole.VIEWER)
        # Cognito responde bien a todo (con MFA activa): el único fallo es el de la auditoría.
        patcher = mock.patch.object(cognito_admin, "call", return_value={"UserMFASettingList": ["SOFTWARE_TOKEN_MFA"]})
        patcher.start()
        self.addCleanup(patcher.stop)

    def state(self):
        account = OrganizationAccount.objects.get(pk=self.org.pk)
        return (
            account.plan, account.status, account.transfer_to_id, account.payment_method,
            OrganizationSettings.objects.get(organization=self.org).version,
            User.objects.get(pk=self.person.pk).is_active,
            Organization.objects.count(), Invitation.objects.count(), SupportSession.objects.count(),
            list(LegalChangeRequest.objects.values_list("status", flat=True)),
            list(ChannelConnection.objects.values_list("secret_ref", flat=True)),
        )

    def writes(self):
        reason = {"reason": "motivo"}
        change = LegalChangeRequest.objects.create(organization=self.org, kind="IDENTITY", reason="x",
                                                   requested_by=self.person)
        connection = ChannelConnection.objects.create(organization=self.org, kind="ESHOP", platform="shopify",
                                                      secret_ref="")
        session = SupportSession.objects.create(staff=self.staff, organization=self.org, person=self.person,
                                                reason="x", minutes=30, ends_at=timezone.now() + timedelta(minutes=30))
        org = f"{BASE}/organizations/{self.org.uuid}"
        billing = {"legal_name": "Acme SL", "tax_id": "B12345678", "fiscal_address": "Calle 1", "postal_code": "28001",
                   "city": "Madrid", "province": "Madrid", "billing_email": "a@acme.es", "payment_method": "SEPA",
                   "version": 1}
        return [
            ("post", f"{BASE}/organizations", {"name": "Nueva", "cif": "B87654321", "province": "Madrid",
                                               "plan": "BASIC", "start": "TRIAL",
                                               "account_manager": str(self.staff.uuid),
                                               "admin_email": "ana@nueva.es"}),
            ("post", f"{org}/plan", {"plan": "ENTERPRISE", **reason}),
            ("put", f"{org}/billing-details", billing),
            ("post", f"{org}/owner-transfer", {"account_manager": str(self.other_manager.uuid), **reason}),
            ("post", f"{org}/suspend", reason),
            *[("post", f"{BASE}/people/{self.person.uuid}/{name}", reason)
              for name in ("reset-mfa", "close-sessions", "password-reset")],
            ("post", f"{BASE}/people/{self.person.uuid}/block", {**reason, "email": "lucia@acme.es"}),
            ("post", f"{BASE}/legal-change-requests/{change.uuid}/approve", reason),
            ("post", f"{BASE}/legal-change-requests/{change.uuid}/reject", reason),
            ("post", f"{BASE}/support-sessions", {"organization": str(self.org.uuid), "person": str(self.person.uuid),
                                                  "minutes": 15, **reason}),
            ("post", f"{BASE}/support-sessions/{session.uuid}/end", {}),
            ("put", f"{BASE}/channel-connections/{connection.uuid}/secret-ref",
             {"secret_ref": "CHANNEL_SECRET_X", **reason}),
        ]

    def test_no_write_survives_a_failed_audit(self):
        writes = self.writes()
        before = self.state()
        # append_many es la entrada común: append delega en él y los lotes lo llaman directamente.
        with mock.patch.object(AuditLog, "append_many", side_effect=RuntimeError("audit down")):
            for method, path, body in writes:
                with self.subTest(method=method, path=path), self.assertRaises(RuntimeError):
                    getattr(self.client, method)(path, body, format="json")
        self.assertEqual(self.state(), before)
        self.assertEqual(AuditLog.objects.count(), 0)

    def test_the_writes_that_need_a_previous_state_also_roll_back(self):
        # unblock, cancelar un traspaso y reenviar una invitación: cada uno con su estado de partida.
        User.objects.filter(pk=self.person.pk).update(is_active=False)
        OrganizationAccount.objects.filter(pk=self.org.pk).update(
            transfer_to=self.other_manager, transfer_reason="x", transfer_requested_by=self.staff,
            transfer_requested_at=timezone.now())
        invitation = Invitation.objects.create(organization=self.org, email="nuevo@acme.es", role=OrgRole.VIEWER,
                                               invited_by=self.person, expires_at=timezone.now() + timedelta(days=1))
        expires = lambda: Invitation.objects.get(pk=invitation.pk).expires_at  # noqa: E731
        before = (self.state(), expires())
        writes = [
            ("post", f"{BASE}/people/{self.person.uuid}/unblock", {"reason": "motivo"}),
            ("delete", f"{BASE}/organizations/{self.org.uuid}/owner-transfer", {}),
            ("post", f"{BASE}/invitations/{invitation.uuid}/resend", {"reason": "motivo"}),
        ]
        with mock.patch.object(AuditLog, "append_many", side_effect=RuntimeError("audit down")):
            for method, path, body in writes:
                with self.subTest(method=method, path=path), self.assertRaises(RuntimeError):
                    getattr(self.client, method)(path, body, format="json")
        self.assertEqual((self.state(), expires()), before)
