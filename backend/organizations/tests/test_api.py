"""Sesión, organizaciones, miembros, invitaciones, ajustes y cambios legales."""
from datetime import timedelta
from uuid import uuid4

from django.core import mail
from django.core.cache import cache
from django.test import override_settings
from django.utils import timezone
from rest_framework.test import APITestCase

from accounts.models import User
from audit.models import AuditLog
from common.testing import make_member, make_organization, make_user, make_warehouse
from organizations.models import (
    Invitation, InvitationStatus, LegalChangeRequest, Membership, Organization, OrganizationSettings,
    OrgRole, WarehouseAccess, WarehouseRole,
)
from organizations.services import AccessSvc

ADMIN, MANAGER, OPERATOR, VIEWER = OrgRole.ADMINISTRATOR, OrgRole.MANAGER, OrgRole.OPERATOR, OrgRole.VIEWER


def make_user_with_email(username, email):
    return User.objects.create(username=username, email=email)


class ApiCase(APITestCase):
    def setUp(self):
        # El límite de invitaciones por minuto cuenta en la caché, que sobrevive a los tests, y con
        # SQLite los ids de usuario se reutilizan: sin limpiarla, un test heredaría el contador de otro.
        cache.clear()
        self.org = make_organization("Acme")
        self.w1 = make_warehouse("W1", self.org)
        self.w2 = make_warehouse("W2", self.org)
        self.admin = make_user_with_email("admin", "admin@lush.test")
        self.admin_member = make_member(self.admin, self.org, ADMIN)
        self.client.force_login(self.admin)

    def in_org(self, org=None):
        self.client.credentials(HTTP_X_ORGANIZATION=str((org or self.org).uuid))

    def login(self, user, org=None):
        self.client.force_login(user)
        self.in_org(org)

    def actions(self, action):
        return AuditLog.objects.filter(action=action)

    def invite(self, email="new@lush.test", role=MANAGER, grants=None, expires_in=7, status=InvitationStatus.PENDING):
        return Invitation.objects.create(
            organization=self.org, email=email, role=role, grants=grants or [], invited_by=self.admin,
            expires_at=timezone.now() + timedelta(days=expires_in), status=status,
        )


class MeTests(ApiCase):
    def test_me_lists_every_warehouse_with_its_effective_role(self):
        ana = make_user_with_email("ana", "ana@lush.test")
        make_member(ana, self.org, OPERATOR, {self.w1: WarehouseRole.MANAGER})
        self.login(ana)
        self.client.credentials()  # sin cabecera
        body = self.client.get("/api/me").json()
        membership = body["memberships"][0]
        self.assertEqual(membership["organization"], {"uuid": str(self.org.uuid), "name": "Acme", "logo_url": None})
        roles = {w["code"]: w["role"] for w in membership["warehouses"]}
        # El rol del almacén nunca supera al de la organización; sin acceso es NONE.
        self.assertEqual(roles, {"W1": "OPERATOR", "W2": "NONE"})

    def test_an_administrator_is_administrator_on_every_warehouse(self):
        body = self.client.get("/api/me").json()
        self.assertEqual({w["role"] for w in body["memberships"][0]["warehouses"]}, {"ADMINISTRATOR"})

    def test_pending_invitations_match_a_verified_email_ignoring_case_and_expired_ones(self):
        ana = make_user_with_email("ana", "Ana@Lush.test")
        mine = self.invite("ana@lush.TEST")
        self.invite("ana@lush.test", status=InvitationStatus.REVOKED)
        self.invite("other@lush.test")
        expired = self.invite("ana@lush.test", expires_in=-1, role=VIEWER)
        expired.status = InvitationStatus.ACCEPTED
        expired.save()
        self.login(ana)
        body = self.client.get("/api/me").json()
        self.assertEqual([i["uuid"] for i in body["pending_invitations"]], [str(mine.uuid)])
        self.assertEqual(body["pending_invitations"][0]["organization"]["name"], "Acme")

    def test_an_expired_invitation_is_not_listed(self):
        ana = make_user_with_email("ana", "ana@lush.test")
        self.invite("ana@lush.test", expires_in=-1)
        self.login(ana)
        self.assertEqual(self.client.get("/api/me").json()["pending_invitations"], [])

    def invite_ana(self, count):
        """`count` invitaciones vivas a ana, de organizaciones distintas y con fechas crecientes."""
        start = timezone.now()
        return [
            Invitation.objects.create(
                organization=make_organization(f"Org {i:02}"), email="ana@lush.test", role=VIEWER,
                invited_by=self.admin, expires_at=start + timedelta(days=7), created_at=start + timedelta(minutes=i),
            )
            for i in range(count)
        ]

    def test_me_caps_the_pending_invitations_and_says_how_many_there_are(self):
        # F10: un tercero puede crear organizaciones e invitar a la víctima sin tope, y /api/me
        # cargaba y firmaba el logo de todas.
        ana = make_user_with_email("ana", "ana@lush.test")
        invitations = self.invite_ana(25)
        self.login(ana)
        body = self.client.get("/api/me").json()
        self.assertEqual([i["uuid"] for i in body["pending_invitations"]], [str(i.uuid) for i in invitations[:20]])
        self.assertEqual((body["pending_invitations_total"], body["pending_invitations_has_more"]), (25, True))

    def test_me_with_few_invitations_has_no_more(self):
        ana = make_user_with_email("ana", "ana@lush.test")
        self.invite_ana(3)
        self.login(ana)
        body = self.client.get("/api/me").json()
        self.assertEqual((len(body["pending_invitations"]), body["pending_invitations_total"]), (3, 3))
        self.assertFalse(body["pending_invitations_has_more"])

    def test_the_newest_invitation_is_reachable_when_there_are_more_than_the_cap(self):
        # Revisión: con 20 invitaciones más antiguas, una legítima que llega la 21 no puede quedar
        # fuera de alcance. /api/me avisa de que hay más y el resto se pide en /api/my-invitations.
        ana = make_user_with_email("ana", "ana@lush.test")
        invitations = self.invite_ana(21)
        newest = invitations[-1]
        self.login(ana)
        me = self.client.get("/api/me").json()
        self.assertNotIn(str(newest.uuid), [i["uuid"] for i in me["pending_invitations"]])
        self.assertTrue(me["pending_invitations_has_more"])
        page = self.client.get("/api/my-invitations?offset=20").json()
        self.assertEqual((page["count"], [i["uuid"] for i in page["results"]]), (21, [str(newest.uuid)]))
        self.assertEqual(page["results"][0]["organization"]["name"], "Org 20")
        # Y se acepta como cualquier otra.
        self.assertEqual(self.client.post(f"/api/my-invitations/{newest.uuid}/accept").status_code, 200)
        me = self.client.get("/api/me").json()
        self.assertEqual((me["pending_invitations_total"], me["pending_invitations_has_more"]), (20, False))

    def test_my_invitations_are_paginated_and_only_mine_alive(self):
        ana = make_user_with_email("ana", "ana@lush.test")
        invitations = self.invite_ana(25)
        Invitation.objects.create(
            organization=self.org, email="ana@lush.test", role=VIEWER, invited_by=self.admin,
            expires_at=timezone.now() - timedelta(days=1),
        )
        Invitation.objects.create(
            organization=self.org, email="otra@lush.test", role=VIEWER, invited_by=self.admin,
            expires_at=timezone.now() + timedelta(days=1),
        )
        self.login(ana)
        first = self.client.get("/api/my-invitations").json()
        self.assertEqual((first["count"], len(first["results"])), (25, 20))
        self.assertEqual(first["results"][0]["uuid"], str(invitations[0].uuid))
        self.assertIsNotNone(first["next"])
        self.assertEqual(len(self.client.get("/api/my-invitations?limit=500").json()["results"]), 25)

    def test_a_user_without_email_has_no_pending_invitations(self):
        Invitation.objects.create(
            organization=self.org, email="a@lush.test", role=VIEWER, invited_by=self.admin,
            expires_at=timezone.now() + timedelta(days=1),
        )
        self.login(make_user("nomail"))
        self.assertEqual(self.client.get("/api/me").json()["pending_invitations"], [])

    def test_patch_me_updates_the_profile_and_the_last_organization(self):
        body = {"first_name": "Ada", "last_name": "L", "auto_enter_last_organization": True,
                "last_organization": str(self.org.uuid)}
        response = self.client.patch("/api/me", body, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.admin.refresh_from_db()
        self.assertEqual((self.admin.first_name, self.admin.auto_enter_last_organization, self.admin.last_organization),
                         ("Ada", True, self.org))
        self.assertEqual(response.json()["last_organization"], str(self.org.uuid))

    def test_a_patched_name_survives_the_next_authentication(self):
        from accounts import cognito
        self.client.patch("/api/me", {"first_name": "Ada"}, format="json")
        cognito.get_or_link_user({"iss": "i", "sub": "s", "username": "admin", "given_name": "Otra"})
        self.admin.refresh_from_db()
        self.assertEqual(self.admin.first_name, "Ada")

    def test_patch_me_rejects_an_organization_the_user_does_not_belong_to(self):
        other = make_organization("Other")
        response = self.client.patch("/api/me", {"last_organization": str(other.uuid)}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("last_organization", response.json())
        # Igual que un uuid inventado: no revela si la organización existe.
        invented = self.client.patch("/api/me", {"last_organization": str(uuid4())}, format="json")
        self.assertEqual(response.json().keys(), invented.json().keys())


class OrganizationTests(ApiCase):
    def test_create_organization_makes_its_admin_settings_and_audit_in_one_go(self):
        ana = make_user("ana")
        self.client.force_login(ana)
        response = self.client.post("/api/organizations", {"name": "Nueva"}, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        org = Organization.objects.get(uuid=response.json()["uuid"])
        self.assertEqual(Membership.objects.get(organization=org).role, ADMIN)
        self.assertEqual(Membership.objects.get(organization=org).user, ana)
        self.assertTrue(OrganizationSettings.objects.filter(organization=org).exists())
        entry = self.actions("organization.create").get()
        self.assertEqual((entry.target_ref, entry.organization_id, entry.actor_id), (str(org.uuid), org.pk, ana.pk))

    def test_a_user_cannot_create_more_than_ten_organizations(self):
        # F10: sin tope, un tercero crea organizaciones e invita a la víctima hasta que su /api/me da timeout.
        ana = make_user("ana")
        self.client.force_login(ana)
        for i in range(10):
            response = self.client.post("/api/organizations", {"name": f"Org {i}"}, format="json")
            self.assertEqual(response.status_code, 201, response.content)
        response = self.client.post("/api/organizations", {"name": "Org 10"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("10 organizaciones", response.json()["detail"])
        self.assertFalse(Organization.objects.filter(name="Org 10").exists())
        # El tope es por usuario, y entrar en una organización por invitación no cuenta.
        self.client.force_login(make_user("bea"))
        self.assertEqual(self.client.post("/api/organizations", {"name": "De Bea"}, format="json").status_code, 201)

    def test_stopping_administering_an_organization_frees_its_slot(self):
        # El tope cuenta las organizaciones que administra hoy, no las que creó alguna vez: quien
        # abandona una (la auditoría impide borrarla) puede crear otra.
        ana = make_user("ana")
        self.client.force_login(ana)
        for i in range(10):
            self.assertEqual(self.client.post("/api/organizations", {"name": f"Org {i}"}, format="json").status_code, 201)
        self.assertEqual(self.client.post("/api/organizations", {"name": "Org 10"}, format="json").status_code, 400)
        Membership.objects.filter(user=ana, organization__name="Org 0").delete()
        response = self.client.post("/api/organizations", {"name": "Org 10"}, format="json")
        self.assertEqual(response.status_code, 201, response.content)
        # Con las 10 otra vez, vuelve a no caber, y el mensaje dice qué hacer.
        response = self.client.post("/api/organizations", {"name": "Org 11"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("deja de administrar", response.json()["detail"])

    def test_create_organization_with_a_blank_name_is_400(self):
        self.assertEqual(self.client.post("/api/organizations", {"name": " "}, format="json").status_code, 400)
        self.assertEqual(Organization.objects.count(), 1)

    def test_the_list_only_has_my_organizations(self):
        make_organization("Other")
        names = [o["name"] for o in self.client.get("/api/organizations").json()["results"]]
        self.assertEqual(names, ["Acme"])

    def test_another_organization_is_404(self):
        other = make_organization("Other")
        self.assertEqual(self.client.get(f"/api/organizations/{other.uuid}").status_code, 404)

    def test_only_the_administrator_edits_the_organization(self):
        ana = make_user("ana")
        make_member(ana, self.org, MANAGER)
        self.client.force_login(ana)
        self.assertEqual(self.client.get(f"/api/organizations/{self.org.uuid}").status_code, 200)
        self.assertEqual(self.client.patch(f"/api/organizations/{self.org.uuid}", {"name": "X"}, format="json").status_code, 403)
        self.client.force_login(self.admin)
        response = self.client.patch(f"/api/organizations/{self.org.uuid}", {"name": "Acme 2"}, format="json")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(self.actions("organization.update").get().target_ref, str(self.org.uuid))

    def test_enter_updates_the_last_access_and_the_last_organization(self):
        response = self.client.post(f"/api/organizations/{self.org.uuid}/enter")
        self.assertEqual(response.status_code, 204)
        self.admin.refresh_from_db()
        self.admin_member.refresh_from_db()
        self.assertEqual(self.admin.last_organization, self.org)
        self.assertIsNotNone(self.admin_member.last_access_at)
        self.assertEqual(self.actions("organization.enter").get().organization_id, self.org.pk)

    def test_enter_an_organization_of_someone_else_is_404(self):
        other = make_organization("Other")
        self.assertEqual(self.client.post(f"/api/organizations/{other.uuid}/enter").status_code, 404)


class MemberTests(ApiCase):
    def setUp(self):
        super().setUp()
        self.ana = make_user("ana")
        self.ana_member = make_member(self.ana, self.org, OPERATOR)
        self.in_org()

    def url(self, member=None, tail=""):
        return f"/api/members/{(member or self.ana_member).uuid}{tail}"

    def test_list_members_with_their_warehouses(self):
        body = self.client.get("/api/members").json()["results"]
        ana = next(m for m in body if m["uuid"] == str(self.ana_member.uuid))
        self.assertEqual(ana["role"], "OPERATOR")
        self.assertEqual({w["code"]: w["role"] for w in ana["warehouses"]}, {"W1": "NONE", "W2": "NONE"})

    def test_only_the_administrator_writes_members(self):
        self.login(self.ana)
        self.assertEqual(self.client.get("/api/members").status_code, 200)
        self.assertEqual(self.client.patch(self.url(), {"role": "ADMINISTRATOR"}, format="json").status_code, 403)
        self.assertEqual(self.client.delete(self.url()).status_code, 403)
        put = self.client.put(self.url(tail=f"/warehouses/{self.w1.uuid}"), {"role": "VIEWER"}, format="json")
        self.assertEqual(put.status_code, 403)

    def test_patch_changes_role_and_job_title_and_audits(self):
        response = self.client.patch(self.url(), {"role": "MANAGER", "job_title": "Jefa"}, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        self.ana_member.refresh_from_db()
        self.assertEqual((self.ana_member.role, self.ana_member.job_title), ("MANAGER", "Jefa"))
        self.assertEqual(self.actions("member.update").get().target_ref, str(self.ana_member.uuid))

    def test_last_admin_cannot_be_demoted_or_removed(self):
        for call in (
            lambda: self.client.patch(self.url(self.admin_member), {"role": "VIEWER"}, format="json"),
            lambda: self.client.delete(self.url(self.admin_member)),  # él mismo
        ):
            response = call()
            self.assertEqual(response.status_code, 400, response.content)
        self.admin_member.refresh_from_db()
        self.assertEqual(self.admin_member.role, ADMIN)

    def test_an_administrator_can_leave_when_another_one_remains(self):
        self.client.patch(self.url(), {"role": "ADMINISTRATOR"}, format="json")
        self.assertEqual(self.client.delete(self.url(self.admin_member)).status_code, 204)
        self.assertEqual(self.actions("member.remove").get().target_ref, str(self.admin_member.uuid))

    def test_delete_removes_the_member_and_audits(self):
        self.assertEqual(self.client.delete(self.url()).status_code, 204)
        self.assertFalse(Membership.objects.filter(pk=self.ana_member.pk).exists())
        self.assertEqual(self.actions("member.remove").count(), 1)

    def test_set_warehouse_role_creates_updates_and_audits(self):
        path = self.url(tail=f"/warehouses/{self.w1.uuid}")
        self.assertEqual(self.client.put(path, {"role": "OPERATOR"}, format="json").status_code, 200)
        self.assertEqual(self.client.put(path, {"role": "VIEWER"}, format="json").status_code, 200)
        self.assertEqual(WarehouseAccess.objects.get(membership=self.ana_member).role, "VIEWER")
        self.assertEqual(self.actions("warehouse_access.set").count(), 2)
        warehouses = {w["code"]: w["role"] for w in self.client.get(self.url()).json()["warehouses"]}
        self.assertEqual(warehouses["W1"], "VIEWER")

    def test_warehouse_role_above_the_org_role_is_400(self):
        response = self.client.put(self.url(tail=f"/warehouses/{self.w1.uuid}"), {"role": "MANAGER"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("role", response.json())
        viewer = make_member(make_user("bea"), self.org, VIEWER)
        response = self.client.put(self.url(viewer, f"/warehouses/{self.w1.uuid}"), {"role": "OPERATOR"}, format="json")
        self.assertEqual(response.status_code, 400)

    def test_administrator_rows_are_not_edited_per_warehouse(self):
        response = self.client.put(
            self.url(self.admin_member, f"/warehouses/{self.w1.uuid}"), {"role": "VIEWER"}, format="json"
        )
        self.assertEqual(response.status_code, 400)

    def test_a_warehouse_of_another_organization_is_404(self):
        foreign = make_warehouse("F1", make_organization("Other"))
        response = self.client.put(self.url(tail=f"/warehouses/{foreign.uuid}"), {"role": "VIEWER"}, format="json")
        self.assertEqual(response.status_code, 404)

    def test_a_member_of_another_organization_is_404(self):
        other = make_organization("Other")
        stranger = make_member(make_user("zoe"), other, VIEWER)
        self.assertEqual(self.client.get(self.url(stranger)).status_code, 404)
        self.assertEqual(self.client.delete(self.url(stranger)).status_code, 404)


class InvitationTests(ApiCase):
    def setUp(self):
        super().setUp()
        self.in_org()

    def post(self, **body):
        body = {"email": "new@lush.test", "role": "MANAGER", "grants": [], **body}
        with self.captureOnCommitCallbacks(execute=True):
            return self.client.post("/api/invitations", body, format="json")

    @override_settings(APP_PUBLIC_URL="https://app.lush.test")
    def test_create_invitation_expires_in_seven_days_and_sends_the_email(self):
        response = self.post(grants=[{"warehouse": str(self.w1.uuid), "role": "OPERATOR"}])
        self.assertEqual(response.status_code, 201, response.content)
        invitation = Invitation.objects.get()
        self.assertEqual(invitation.status, "PENDING")
        self.assertAlmostEqual(invitation.expires_at, timezone.now() + timedelta(days=7), delta=timedelta(minutes=1))
        self.assertEqual(invitation.grants, [{"warehouse": str(self.w1.uuid), "role": "OPERATOR"}])
        (email,) = mail.outbox
        self.assertEqual(email.to, ["new@lush.test"])
        self.assertIn("https://app.lush.test", email.body)
        self.assertIn("Acme", email.body)
        self.assertEqual(self.actions("invitation.create").get().target_ref, str(invitation.uuid))

    def test_the_default_link_points_to_the_app(self):
        self.post()
        self.assertIn("http://localhost:5190", mail.outbox[0].body)

    def test_grant_above_org_role_is_400_on_that_grant(self):
        grants = [
            {"warehouse": str(self.w1.uuid), "role": "VIEWER"},
            {"warehouse": str(self.w2.uuid), "role": "MANAGER"},
        ]
        response = self.post(role="OPERATOR", grants=grants)
        self.assertEqual(response.status_code, 400)
        self.assertTrue(response.json()["grants"][1]["role"])
        self.assertFalse(response.json()["grants"][0])
        self.assertFalse(Invitation.objects.exists())
        self.assertEqual(mail.outbox, [])

    def test_a_grant_for_a_warehouse_of_another_organization_is_400(self):
        foreign = make_warehouse("F1", make_organization("Other"))
        response = self.post(grants=[{"warehouse": str(foreign.uuid), "role": "VIEWER"}])
        self.assertEqual(response.status_code, 400)
        self.assertIn("warehouse", response.json()["grants"][0])

    def test_an_administrator_invitation_has_no_per_warehouse_grants(self):
        response = self.post(role="ADMINISTRATOR", grants=[{"warehouse": str(self.w1.uuid), "role": "VIEWER"}])
        self.assertEqual(response.status_code, 400)

    def test_a_second_live_invitation_for_the_same_email_is_400(self):
        self.assertEqual(self.post().status_code, 201)
        self.assertEqual(self.post(email="NEW@lush.test").status_code, 400)

    def test_an_expired_invitation_does_not_block_a_new_one(self):
        self.invite("new@lush.test", expires_in=-1)
        self.assertEqual(self.post().status_code, 201)

    def test_inviting_a_current_member_is_400(self):
        self.assertEqual(self.post(email="ADMIN@lush.test").status_code, 400)

    def test_only_the_administrator_uses_invitations(self):
        invitation = self.invite()
        ana = make_user("ana")
        make_member(ana, self.org, MANAGER)
        self.login(ana)
        self.assertEqual(self.client.get("/api/invitations").status_code, 403)
        self.assertEqual(self.post().status_code, 403)
        self.assertEqual(self.client.post(f"/api/invitations/{invitation.uuid}/revoke").status_code, 403)
        self.assertEqual(self.client.post(f"/api/invitations/{invitation.uuid}/resend").status_code, 403)

    def test_list_invitations(self):
        invitation = self.invite()
        results = self.client.get("/api/invitations").json()["results"]
        self.assertEqual([r["uuid"] for r in results], [str(invitation.uuid)])

    def test_revoke_marks_it_revoked_and_audits(self):
        invitation = self.invite()
        self.assertEqual(self.client.post(f"/api/invitations/{invitation.uuid}/revoke").status_code, 200)
        invitation.refresh_from_db()
        self.assertEqual(invitation.status, "REVOKED")
        self.assertEqual(self.actions("invitation.revoke").get().target_ref, str(invitation.uuid))

    def test_revoke_or_resend_a_non_pending_invitation_is_400(self):
        invitation = self.invite(status=InvitationStatus.ACCEPTED)
        for action in ("revoke", "resend"):
            response = self.client.post(f"/api/invitations/{invitation.uuid}/{action}")
            self.assertEqual(response.status_code, 400, action)

    def test_resend_extends_the_expiry_and_sends_the_email_again(self):
        invitation = self.invite(expires_in=1)
        with self.captureOnCommitCallbacks(execute=True):
            response = self.client.post(f"/api/invitations/{invitation.uuid}/resend")
        self.assertEqual(response.status_code, 200)
        invitation.refresh_from_db()
        self.assertAlmostEqual(invitation.expires_at, timezone.now() + timedelta(days=7), delta=timedelta(minutes=1))
        self.assertEqual(len(mail.outbox), 1)
        self.assertEqual(self.actions("invitation.resend").count(), 1)

    def test_the_resend_service_is_reusable_and_only_works_on_pending(self):
        invitation = self.invite(expires_in=-1)  # caducada pero PENDING: se puede reenviar
        with self.captureOnCommitCallbacks(execute=True):
            AccessSvc().resend_invitation(invitation, self.admin)
        invitation.refresh_from_db()
        self.assertGreater(invitation.expires_at, timezone.now())
        invitation.status = InvitationStatus.REJECTED
        invitation.save()
        from common.errors import DomainError
        with self.assertRaises(DomainError):
            AccessSvc().resend_invitation(invitation, self.admin)


class MyInvitationTests(ApiCase):
    def setUp(self):
        super().setUp()
        self.ana = make_user_with_email("ana", "Ana@lush.test")
        self.login(self.ana)
        self.client.credentials()

    def test_accept_creates_the_membership_and_the_warehouse_access(self):
        invitation = self.invite(
            "ana@lush.test", role=OPERATOR,
            grants=[{"warehouse": str(self.w1.uuid), "role": "OPERATOR"}, {"warehouse": str(self.w2.uuid), "role": "VIEWER"}],
        )
        response = self.client.post(f"/api/my-invitations/{invitation.uuid}/accept")
        self.assertEqual(response.status_code, 200, response.content)
        membership = Membership.objects.get(user=self.ana, organization=self.org)
        self.assertEqual(membership.role, "OPERATOR")
        self.assertEqual(
            {a.warehouse.code: a.role for a in membership.warehouse_access.select_related("warehouse")},
            {"W1": "OPERATOR", "W2": "VIEWER"},
        )
        invitation.refresh_from_db()
        self.assertEqual(invitation.status, "ACCEPTED")
        self.assertEqual(self.actions("invitation.accept").get().actor_id, self.ana.pk)

    def test_reject_marks_it_rejected_and_audits(self):
        invitation = self.invite("ana@lush.test")
        self.assertEqual(self.client.post(f"/api/my-invitations/{invitation.uuid}/reject").status_code, 204)
        invitation.refresh_from_db()
        self.assertEqual(invitation.status, "REJECTED")
        self.assertFalse(Membership.objects.filter(user=self.ana).exists())
        self.assertEqual(self.actions("invitation.reject").count(), 1)

    def test_an_invitation_for_another_email_is_404(self):
        invitation = self.invite("other@lush.test")
        for action in ("accept", "reject"):
            self.assertEqual(self.client.post(f"/api/my-invitations/{invitation.uuid}/{action}").status_code, 404)

    def test_an_expired_or_non_pending_invitation_is_400(self):
        for invitation in (self.invite("ana@lush.test", expires_in=-1), self.invite("ana@lush.test", status="REVOKED")):
            for action in ("accept", "reject"):
                response = self.client.post(f"/api/my-invitations/{invitation.uuid}/{action}")
                self.assertEqual(response.status_code, 400, action)
        self.assertFalse(Membership.objects.filter(user=self.ana).exists())

    def test_accepting_when_already_a_member_is_400(self):
        make_member(self.ana, self.org, VIEWER)
        invitation = self.invite("ana@lush.test")
        self.assertEqual(self.client.post(f"/api/my-invitations/{invitation.uuid}/accept").status_code, 400)


class SettingsTests(ApiCase):
    def setUp(self):
        super().setUp()
        OrganizationSettings.objects.create(organization=self.org)
        self.in_org()

    def test_get_is_open_to_any_member_and_put_needs_the_administrator(self):
        ana = make_user("ana")
        make_member(ana, self.org, VIEWER)
        self.login(ana)
        self.assertEqual(self.client.get("/api/organization-settings").json()["version"], 1)
        response = self.client.put("/api/organization-settings", {"version": 1, "trade_name": "X"}, format="json")
        self.assertEqual(response.status_code, 403)

    def test_put_saves_increments_the_version_and_audits(self):
        response = self.client.put(
            "/api/organization-settings", {"version": 1, "trade_name": "Madrid", "picking_policy": "FIFO"}, format="json"
        )
        self.assertEqual(response.status_code, 200, response.content)
        self.assertEqual((response.json()["version"], response.json()["trade_name"]), (2, "Madrid"))
        self.assertEqual(OrganizationSettings.objects.get().picking_policy, "FIFO")
        self.assertEqual(self.actions("settings.update").count(), 1)

    def test_legal_fields_are_read_only_but_the_version_still_goes_up(self):
        OrganizationSettings.objects.update(tax_id="B111", legal_name="Acme SA")
        body = {"version": 1, "tax_id": "B999", "legal_name": "Otra", "trade_name": "Acme SL"}
        response = self.client.put("/api/organization-settings", body, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        row = OrganizationSettings.objects.get()
        self.assertEqual((row.tax_id, row.legal_name, row.trade_name, row.version), ("B111", "Acme SA", "Acme SL", 2))

    def test_admin_edits_address_and_privacy_but_not_tax_id(self):
        OrganizationSettings.objects.update(tax_id="B111", legal_name="Acme SL")
        body = {
            "version": 1, "tax_id": "B999", "legal_name": "Otra", "country_code": "FR", "fiscal_address": "Calle 1",
            "address_line2": "2B", "postal_code": "41001", "city": "Sevilla", "province": "Sevilla",
            "privacy_email": "dpo@acme.test", "billing_contact_name": "Ana",
        }
        response = self.client.put("/api/organization-settings", body, format="json")
        self.assertEqual(response.status_code, 200, response.content)
        row = OrganizationSettings.objects.get()
        self.assertEqual((row.tax_id, row.legal_name, row.country_code), ("B111", "Acme SL", "ES"))
        self.assertEqual(
            (row.fiscal_address, row.address_line2, row.postal_code, row.city, row.province, row.privacy_email,
             row.billing_contact_name),
            ("Calle 1", "2B", "41001", "Sevilla", "Sevilla", "dpo@acme.test", "Ana"),
        )

    def test_unknown_province_is_400(self):
        response = self.client.put("/api/organization-settings", {"version": 1, "province": "Atlantis"}, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("province", response.json())
        self.assertEqual(OrganizationSettings.objects.get().version, 1)

    def test_a_stale_version_is_409_and_changes_nothing(self):
        self.client.put("/api/organization-settings", {"version": 1, "trade_name": "A"}, format="json")
        response = self.client.put("/api/organization-settings", {"version": 1, "trade_name": "B"}, format="json")
        self.assertEqual(response.status_code, 409)
        self.assertIn("detail", response.json())
        self.assertEqual(OrganizationSettings.objects.get().trade_name, "A")

    def test_put_without_a_version_is_400(self):
        self.assertEqual(self.client.put("/api/organization-settings", {"trade_name": "A"}, format="json").status_code, 400)


class LegalChangeTests(ApiCase):
    def setUp(self):
        super().setUp()
        self.in_org()

    def test_an_administrator_requests_a_change_and_it_is_audited(self):
        response = self.client.post(
            "/api/legal-change-requests",
            {"kind": "IDENTITY", "reason": "Cambio de razón social",
             "proposed": {"legal_name": "Nueva SL", "tax_id": "B12345674"}},
            format="json",
        )
        self.assertEqual(response.status_code, 201, response.content)
        request = LegalChangeRequest.objects.get()
        self.assertEqual((request.requested_by, request.status, request.organization), (self.admin, "PENDING", self.org))
        self.assertEqual(self.actions("legal_change.request").get().target_ref, str(request.uuid))

    def post(self, kind, proposed, reason="x"):
        return self.client.post(
            "/api/legal-change-requests", {"kind": kind, "reason": reason, "proposed": proposed}, format="json"
        )

    def test_identity_request_validates_proposed_nif(self):
        for proposed in ({}, {"legal_name": "Nueva SL"}, {"legal_name": "Nueva SL", "tax_id": "B1234567X"},
                         {"legal_name": "", "tax_id": "B12345674"}, {"legal_name": "N", "tax_id": "B12345674", "x": 1}):
            response = self.post("IDENTITY", proposed)
            self.assertEqual(response.status_code, 400, proposed)
            self.assertIn("proposed", response.json())
        response = self.post("PRIVACY", {"legal_name": "N"})
        self.assertEqual(response.status_code, 400)
        self.assertFalse(LegalChangeRequest.objects.exists())
        self.assertEqual(self.post("IDENTITY", {"legal_name": "Nueva SL", "tax_id": "b-1234567-4"}).status_code, 201)
        self.assertEqual(LegalChangeRequest.objects.get().proposed, {"legal_name": "Nueva SL", "tax_id": "B12345674"})

    def test_one_pending_request_per_kind(self):
        self.assertEqual(self.post("PRIVACY", {}).status_code, 201)
        response = self.post("PRIVACY", {})
        self.assertEqual(response.status_code, 400)
        self.assertIn("kind", response.json())
        self.assertEqual(self.post("IDENTITY", {"legal_name": "N", "tax_id": "B12345674"}).status_code, 201)
        LegalChangeRequest.objects.filter(kind="PRIVACY").update(status="REJECTED")
        self.assertEqual(self.post("PRIVACY", {}).status_code, 201)

    def test_a_blank_reason_is_400(self):
        for reason in ("", "   "):
            response = self.client.post("/api/legal-change-requests", {"kind": "PRIVACY", "reason": reason}, format="json")
            self.assertEqual(response.status_code, 400)
            self.assertIn("reason", response.json())
        self.assertFalse(LegalChangeRequest.objects.exists())

    def test_the_list_is_open_to_members_but_post_needs_the_administrator(self):
        ana = make_user("ana")
        make_member(ana, self.org, VIEWER)
        self.login(ana)
        self.assertEqual(self.client.get("/api/legal-change-requests").status_code, 200)
        response = self.client.post("/api/legal-change-requests", {"kind": "IDENTITY", "reason": "x"}, format="json")
        self.assertEqual(response.status_code, 403)
        self.assertFalse(LegalChangeRequest.objects.exists())
