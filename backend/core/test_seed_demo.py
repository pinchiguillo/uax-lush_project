"""manage.py seed_demo: organización de demostración con datos coherentes e idempotente."""
from datetime import timedelta
from io import StringIO

from django.core.management import call_command
from django.test import TestCase
from django.utils import timezone

from accounts.models import User
from catalog.models import Lot, Product
from inventory.models import CountStatus, CycleCount, StockItem, StockMovement
from orders.models import Order, OrderStatus
from organizations.models import Invitation, Membership, OrgRole
from receiving.models import Reception, ReceptionStatus
from reports.models import ScheduledExport
from staff.models import OrganizationAccount, OrganizationStatus
from staff.plans import Plan
from transfers.models import Transfer, TransferStatus
from warehouses.models import Location, Warehouse

from .management.commands.seed_demo import DEMO_ORGANIZATION_UUID


def seed(email="ana@example.com"):
    call_command("seed_demo", "--email", email, stdout=StringIO())


def counts():
    models = (Warehouse, Location, Product, Lot, StockItem, StockMovement, Order, Reception, Transfer, CycleCount,
              ScheduledExport, Membership, Invitation, User)
    return {model.__name__: model.objects.count() for model in models}


class SeedDemoTests(TestCase):
    def test_seed_demo_is_idempotent(self):
        seed()
        first = counts()
        seed()
        self.assertEqual(counts(), first)

    def test_a_second_run_only_grants_access_to_another_email(self):
        seed()
        first = counts()
        seed("otra@example.com")
        # Solo hay una invitación más: los datos no se vuelven a sembrar.
        after = counts()
        self.assertEqual({k: after[k] - first[k] for k in after if after[k] != first[k]}, {"Invitation": 1})
        user = User.objects.create(username="ana", email="ana@example.com")
        seed()
        membership = Membership.objects.get(user=user)
        self.assertEqual(membership.role, OrgRole.ADMINISTRATOR)
        # Un miembro con otro rol también pasa a administrador al repetirlo.
        membership.role = OrgRole.VIEWER
        membership.save(update_fields=["role"])
        seed()
        self.assertEqual(Membership.objects.get(user=user).role, OrgRole.ADMINISTRATOR)

    def test_a_second_run_renews_an_expired_invitation(self):
        seed()
        Invitation.objects.update(expires_at=timezone.now() - timedelta(days=1))
        seed()
        live = Invitation.objects.get(status="PENDING")
        self.assertGreater(live.expires_at, timezone.now() + timedelta(days=29))
        self.assertEqual(Invitation.objects.filter(status="REVOKED").count(), 1)

    def test_the_technical_user_is_not_a_member(self):
        seed()
        self.assertFalse(Membership.objects.filter(user__username="demo-seed").exists())
        # Una demo sembrada antes, con demo-seed como miembro, lo pierde al volver a ejecutar.
        Membership.objects.create(user=User.objects.get(username="demo-seed"), organization_id=Warehouse.objects.first().organization_id,
                                  role=OrgRole.ADMINISTRATOR)
        seed()
        self.assertFalse(Membership.objects.filter(user__username="demo-seed").exists())

    def test_account_is_professional_and_active(self):
        seed()
        account = OrganizationAccount.objects.get(organization__uuid=DEMO_ORGANIZATION_UUID)
        self.assertEqual((account.plan, account.status, account.trial_ends_on), (Plan.PROFESSIONAL, OrganizationStatus.ACTIVE, None))

    def test_unknown_email_gets_an_invitation(self):
        seed("nueva@example.com")
        self.assertEqual(Invitation.objects.get().role, OrgRole.ADMINISTRATOR)
        self.assertFalse(Membership.objects.filter(user__email="nueva@example.com").exists())

    def test_existing_user_becomes_administrator(self):
        user = User.objects.create(username="ana", email="ana@example.com")
        seed()
        self.assertEqual(Membership.objects.get(user=user).role, OrgRole.ADMINISTRATOR)
        self.assertFalse(Invitation.objects.exists())

    def test_data_shows_every_state_the_app_needs(self):
        seed()
        today = timezone.localdate()
        self.assertEqual((Warehouse.objects.count(), Product.objects.count()), (2, 8))
        self.assertTrue(Location.objects.filter(code="MAD-01-A01-1").exists())
        self.assertTrue(Lot.objects.filter(expires_at__lt=today).exists())
        self.assertTrue(Lot.objects.filter(expires_at__gte=today, expires_at__lte=today + timedelta(days=30)).exists())
        self.assertTrue(Order.objects.filter(status=OrderStatus.PICKING).exists())
        self.assertTrue(Order.objects.filter(status=OrderStatus.PENDING).exists())
        self.assertTrue(Transfer.objects.filter(status=TransferStatus.CONFIRMED).exists())
        self.assertTrue(CycleCount.objects.filter(status=CountStatus.OPEN).exists())
        self.assertEqual(set(Reception.objects.values_list("status", flat=True)),
                         {ReceptionStatus.EXPECTED, ReceptionStatus.RECEIVED, ReceptionStatus.INCIDENT})
