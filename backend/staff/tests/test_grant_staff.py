from io import StringIO

from django.core.management import CommandError, call_command
from django.test import TestCase

from accounts.models import User
from audit.models import AuditLog
from common.permissions import staff_roles
from common.testing import make_user


def grant(*args):
    call_command("grant_staff", *args, stdout=StringIO())


class GrantStaffTests(TestCase):
    def setUp(self):
        self.user = make_user("ana")
        self.user.email = "ana@example.com"
        self.user.save()

    def roles(self):
        return staff_roles(User.objects.get(pk=self.user.pk))  # usuario nuevo: sin la caché de roles

    def test_grant_by_username_or_email_and_revoke_are_audited(self):
        grant("ana", "support")
        grant("ANA@example.com", "admin")
        self.assertEqual(self.roles(), {"staff:support", "staff:admin"})
        grant("ana", "support", "--revoke")
        self.assertEqual(self.roles(), {"staff:admin"})
        self.assertEqual(list(AuditLog.objects.order_by("seq").values_list("action", "target_ref")), [
            ("staff.granted", "ana:staff:support"), ("staff.granted", "ana:staff:admin"),
            ("staff.revoked", "ana:staff:support"),
        ])
        self.assertIsNone(AuditLog.first_broken())

    def test_repeating_a_grant_changes_and_audits_nothing(self):
        grant("ana", "billing")
        grant("ana", "billing")
        grant("ana", "support", "--revoke")
        self.assertEqual(AuditLog.objects.count(), 1)

    def test_an_unknown_user_or_role_fails(self):
        with self.assertRaises(CommandError):
            grant("nadie", "support")
        with self.assertRaises(CommandError):
            grant("ana", "root")
        self.assertEqual(self.roles(), set())

    def test_an_email_only_matches_the_email_never_a_username(self):
        # Alguien se registró con el correo de Ana como username: con '@' solo cuenta el email.
        impostor = make_user("ana@example.com")
        grant("ana@example.com", "admin")
        self.assertEqual(self.roles(), {"staff:admin"})
        self.assertEqual(staff_roles(User.objects.get(pk=impostor.pk)), set())
        make_user("otro@example.com")  # sin email: no se le encuentra por su username con '@'
        with self.assertRaises(CommandError):
            grant("otro@example.com", "admin")
