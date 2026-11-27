from datetime import UTC, datetime

from django.db import IntegrityError, transaction
from django.test import TestCase

from audit.models import AuditLog
from common.testing import make_location, make_member, make_organization, make_product, make_user, make_warehouse
from organizations.models import Membership, OrgRole, WarehouseAccess, WarehouseRole


class OrganizationScopeTests(TestCase):
    def test_two_organizations_can_repeat_sku_and_warehouse_code(self):
        a, b = make_organization("A"), make_organization("B")
        make_product("SKU-1", organization=a)
        make_product("SKU-1", organization=b)
        make_warehouse("WH1", organization=a)
        make_warehouse("WH1", organization=b)

    def test_same_org_repeated_sku_ignoring_case_is_rejected(self):
        org = make_organization()
        make_product("ab-1", organization=org)
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_product("AB-1", organization=org)

    def test_location_takes_organization_from_its_zone(self):
        org = make_organization("A")
        location = make_location(make_warehouse("WH1", organization=org), "WH1-A-01")
        self.assertEqual(location.organization, org)


class MembershipTests(TestCase):
    def test_membership_is_unique_per_user_and_org(self):
        user, org = make_user(), make_organization()
        make_member(user, org, OrgRole.VIEWER)
        with self.assertRaises(IntegrityError), transaction.atomic():
            make_member(user, org, OrgRole.MANAGER)

    def test_make_member_grants_warehouse_access(self):
        org = make_organization()
        warehouse = make_warehouse(organization=org)
        member = make_member(make_user(), org, OrgRole.OPERATOR, {warehouse: WarehouseRole.MANAGER})
        self.assertEqual(Membership.objects.count(), 1)
        self.assertEqual(WarehouseAccess.objects.get(membership=member).role, WarehouseRole.MANAGER)


class AuditHashTests(TestCase):
    def _entry(self, **extra):
        return AuditLog(
            seq=1, action="x.y", target_ref="item:1", prev_hash="0" * 64,
            occurred_at=datetime(2026, 1, 2, 3, 4, 5, tzinfo=UTC), **extra,
        )

    def test_audit_hash_without_organization_is_unchanged(self):
        # Literal calculado con la implementación anterior a las organizaciones.
        self.assertEqual(
            self._entry().compute_hash(), "075ef0de2e7cf5e1c8b04c32e213f16660f54b4f0b6b83894e3e05040c66d3aa"
        )

    def test_audit_hash_covers_the_organization(self):
        org = make_organization()
        entry = AuditLog.append(action="x.y", target_ref="item:1", organization_id=org.pk)
        self.assertEqual(entry.organization_id, org.pk)
        self.assertNotEqual(entry.hash, self._entry().compute_hash())
        self.assertIsNone(AuditLog.first_broken())
