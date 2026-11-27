"""manage.py grant_org_admin: primer administrador de la organización por defecto."""
from io import StringIO

from django.core.management import call_command
from django.core.management.base import CommandError
from django.test import TestCase

from audit.models import AuditLog
from common.testing import make_member, make_organization, make_user
from organizations.models import Membership, Organization, OrganizationSettings, OrgRole


def grant(*args):
    out = StringIO()
    call_command("grant_org_admin", *args, stdout=out)
    return out.getvalue()


class GrantOrgAdminTests(TestCase):
    def test_grant_org_admin_makes_user_admin_of_default_org_and_is_idempotent(self):
        org = make_organization("Organización por defecto")
        user = make_user("ana")
        make_member(user, org, OrgRole.VIEWER)
        self.assertIn("ana", grant("ana"))
        grant("ana")
        self.assertEqual(Membership.objects.get(user=user, organization=org).role, OrgRole.ADMINISTRATOR)
        self.assertTrue(OrganizationSettings.objects.filter(organization=org).exists())
        entries = AuditLog.objects.filter(action="member.grant_admin")
        self.assertEqual(entries.count(), 1)
        self.assertEqual((entries[0].actor_id, entries[0].organization_id), (None, org.pk))

    def test_creates_the_membership_in_a_given_organization(self):
        org = make_organization("Otra")
        user = make_user("ana")
        grant("ana", "--organization", str(org.uuid))
        self.assertEqual(Membership.objects.get(user=user, organization=org).role, OrgRole.ADMINISTRATOR)

    def test_clear_errors(self):
        make_user("ana")
        with self.assertRaisesMessage(CommandError, "No existe el usuario"):
            grant("nadie")
        with self.assertRaisesMessage(CommandError, "No existe la organización"):
            grant("ana")
        Organization.objects.create(name="Organización por defecto")
        Organization.objects.create(name="Organización por defecto")
        with self.assertRaisesMessage(CommandError, "varias"):
            grant("ana")
        with self.assertRaisesMessage(CommandError, "No existe la organización"):
            grant("ana", "--organization", "no-es-uuid")
