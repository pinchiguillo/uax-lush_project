"""Límites del plan: almacenes y personas, y el endpoint que los muestra."""
import threading
import time

from django.core.cache import cache
from django.db import connection, transaction
from django.test import skipUnlessDBFeature

from audit.models import AuditHead, AuditLog
from common.errors import DomainError
from common.testing import CommittingTestCase, make_member, make_organization, make_user, set_plan
from accounts.models import User
from organizations.models import Invitation, InvitationStatus, Membership, OrgRole
from organizations.services import AccessSvc
from organizations.tests.test_api import ADMIN, VIEWER, ApiCase
from staff.plans import Plan
from warehouses.models import Warehouse


class LimitTests(ApiCase):
    def setUp(self):
        super().setUp()
        self.in_org()

    def invite_post(self, email):
        return self.client.post("/api/invitations", {"email": email, "role": "MANAGER", "grants": []}, format="json")

    def test_invitations_are_throttled_to_ten_per_minute(self):
        # F10: crear invitaciones a ritmo ilimitado permite inundar a una víctima. Plan grande para
        # que el límite de personas no corte antes que el throttling.
        cache.clear()
        set_plan(self.org, Plan.ENTERPRISE)
        for i in range(10):
            self.assertEqual(self.invite_post(f"p{i}@lush.test").status_code, 201)
        response = self.invite_post("p10@lush.test")
        self.assertEqual(response.status_code, 429)
        self.assertFalse(Invitation.objects.filter(email="p10@lush.test").exists())

    def test_sixth_person_on_basic_is_400(self):
        # Admin + 3 miembros + 1 invitación viva = 5: la sexta persona ya no cabe.
        for i in range(3):
            make_member(make_user(f"m{i}"), self.org, VIEWER)
        self.assertEqual(self.invite_post("a@lush.test").status_code, 201)
        response = self.invite_post("b@lush.test")
        self.assertEqual(response.status_code, 400)
        self.assertIn("límite de personas", response.json()["detail"])

    def test_an_expired_invitation_does_not_take_a_seat(self):
        for i in range(3):
            make_member(make_user(f"m{i}"), self.org, VIEWER)
        self.invite("old@lush.test", expires_in=-1)
        self.assertEqual(self.invite_post("a@lush.test").status_code, 201)

    def test_resending_an_expired_invitation_with_the_plan_full_is_400(self):
        # Admin + 3 miembros + Y viva = 5: reactivar X daría seis personas al aceptar las dos.
        for i in range(3):
            make_member(make_user(f"m{i}"), self.org, VIEWER)
        old = self.invite("old@lush.test", expires_in=-1)
        self.assertEqual(self.invite_post("y@lush.test").status_code, 201)
        response = self.client.post(f"/api/invitations/{old.uuid}/resend")
        self.assertEqual(response.status_code, 400)
        self.assertIn("límite de personas", response.json()["detail"])
        # Una viva ya ocupa su plaza: reenviarla sí se puede.
        live = Invitation.objects.get(email="y@lush.test")
        self.assertEqual(self.client.post(f"/api/invitations/{live.uuid}/resend").status_code, 200)

    def test_a_bigger_plan_raises_the_people_limit(self):
        for i in range(4):
            make_member(make_user(f"m{i}"), self.org, VIEWER)
        set_plan(self.org, Plan.PROFESSIONAL)
        self.assertEqual(self.invite_post("a@lush.test").status_code, 201)

    def test_accepting_after_a_downgrade_respects_the_people_limit(self):
        # Admin + 4 miembros = 5 en profesional, con dos invitaciones vivas; al bajar a básico ya no caben.
        set_plan(self.org, Plan.PROFESSIONAL)
        for i in range(4):
            make_member(make_user(f"m{i}"), self.org, VIEWER)
        late = self.invite("late@lush.test")
        self.invite("other@lush.test")
        set_plan(self.org, Plan.BASIC)
        guest = User.objects.create(username="late", email="late@lush.test")
        with self.assertRaisesMessage(DomainError, "límite de personas"):
            AccessSvc().accept_invitation(late, guest)
        late.refresh_from_db()
        self.assertEqual(late.status, InvitationStatus.PENDING)
        # Con una plaza libre se acepta, aunque haya otra invitación viva.
        Membership.objects.filter(user__username="m0").delete()
        self.assertEqual(AccessSvc().accept_invitation(late, guest).role, late.role)

    def test_second_warehouse_on_basic_is_400(self):
        Warehouse.objects.filter(code="W2").delete()
        body = {"code": "W3", "name": "Third", "city": "Madrid"}
        response = self.client.post("/api/warehouses", body, format="json")
        self.assertEqual(response.status_code, 400)
        self.assertIn("límite de almacenes", response.json()["detail"])

    def test_the_first_warehouse_and_a_bigger_plan_are_allowed(self):
        Warehouse.objects.all().delete()
        self.assertEqual(self.client.post("/api/warehouses", {"code": "A", "name": "A", "city": "x"}).status_code, 201)
        set_plan(self.org, Plan.PROFESSIONAL)
        self.assertEqual(self.client.post("/api/warehouses", {"code": "B", "name": "B", "city": "x"}).status_code, 201)

    def test_inactive_warehouses_count(self):
        Warehouse.objects.filter(code="W2").delete()
        Warehouse.objects.filter(code="W1").update(is_active=False)
        self.assertEqual(self.client.post("/api/warehouses", {"code": "A", "name": "A", "city": "x"}).status_code, 400)

    def test_a_non_admin_gets_403_not_the_limit_error(self):
        viewer = make_user("v")
        make_member(viewer, self.org, VIEWER)
        self.login(viewer)
        self.assertEqual(self.client.post("/api/warehouses", {"code": "A", "name": "A", "city": "x"}).status_code, 403)

    def test_plan_endpoint_for_viewer(self):
        viewer = make_user("v")
        make_member(viewer, self.org, VIEWER)
        self.invite("a@lush.test")
        self.invite("old@lush.test", expires_in=-1)
        self.login(viewer)
        body = self.client.get("/api/plan").json()
        self.assertEqual(body["plan"], "BASIC")
        self.assertEqual(body["status"], "TRIAL")
        self.assertEqual((body["price"], body["max_warehouses"], body["max_people"]), (49, 1, 5))
        self.assertEqual((body["warehouses"], body["people"], body["pending_invitations"]), (2, 2, 1))
        self.assertIsNotNone(body["trial_ends_on"])

    def test_plan_endpoint_needs_the_header(self):
        self.client.credentials()
        self.assertEqual(self.client.get("/api/plan").status_code, 404)


@skipUnlessDBFeature("has_select_for_update")
class ConcurrentLimitTests(CommittingTestCase):
    def test_concurrent_invitations_cannot_exceed_limit(self):
        org = make_organization("Acme")
        admin = make_user("admin")
        make_member(admin, org, ADMIN)
        for i in range(2):
            make_member(make_user(f"m{i}"), org, OrgRole.VIEWER)
        results = []

        def invite(n):
            try:
                AccessSvc().create_invitation(org, admin, email=f"p{n}@lush.test", role=OrgRole.VIEWER)
                results.append("ok")
            except DomainError:
                results.append("refused")
            finally:
                connection.close()

        threads = [threading.Thread(target=invite, args=(n,)) for n in range(6)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        # Quedaban 2 plazas de 5.
        self.assertEqual(sorted(results), ["ok", "ok", "refused", "refused", "refused", "refused"])
        self.assertEqual(Invitation.objects.filter(organization=org).count(), 2)

    def test_audit_writer_and_invitation_do_not_deadlock(self):
        # A tiene AuditHead y luego inserta un AuditLog de la organización (KEY SHARE sobre ella);
        # B tiene el bloqueo de la organización y espera a AuditHead. Con FOR UPDATE se interbloqueaban.
        org = make_organization("Acme")
        admin = make_user("admin")
        make_member(admin, org, ADMIN)
        head_locked, errors = threading.Event(), []

        def writer():
            try:
                with transaction.atomic():
                    AuditHead.objects.select_for_update().get_or_create(pk=1)
                    head_locked.set()
                    time.sleep(1)  # B coge el bloqueo de la organización y queda esperando a AuditHead
                    AuditLog.append(action="probe", target_ref="x", organization_id=org.pk)
            except Exception as e:
                errors.append(("writer", str(e)))
            finally:
                connection.close()

        def inviter():
            try:
                head_locked.wait()
                AccessSvc().create_invitation(org, admin, email="p@lush.test", role=OrgRole.VIEWER)
            except Exception as e:
                errors.append(("inviter", str(e)))
            finally:
                connection.close()

        threads = [threading.Thread(target=writer), threading.Thread(target=inviter)]
        [t.start() for t in threads]
        [t.join() for t in threads]
        self.assertEqual(errors, [])
