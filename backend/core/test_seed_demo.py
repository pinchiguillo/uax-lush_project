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
    return [model.objects.count() for model in models]


class SeedDemoTests(TestCase):
    def test_seed_demo_is_idempotent(self):
        seed()
        first = counts()
        seed()
        seed("otra@example.com")
        self.assertEqual(counts(), first)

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
