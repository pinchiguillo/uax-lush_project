"""Cuentas de las organizaciones (migración y las que falten tras desplegar) y la exportación."""
from unittest import mock

from django.db import connection
from django.db.migrations.executor import MigrationExecutor
from django.test import skipUnlessDBFeature
from rest_framework.test import APITestCase

from audit.models import AuditLog

from common.testing import CommittingTestCase, make_organization
from staff.models import OrganizationAccount, OrganizationStatus

from .utils import make_staff

BEFORE = [("staff", "0002_organization_account_notes_invoices_support")]


class ExistingOrganizationsMigrationTests(CommittingTestCase):
    def tearDown(self):
        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
        super().tearDown()

    def test_existing_organizations_get_active_accounts_after_the_last_code(self):
        executor = MigrationExecutor(connection)
        executor.migrate(BEFORE)
        old = executor.loader.project_state(BEFORE).apps
        Organization = old.get_model("organizations", "Organization")
        Account = old.get_model("staff", "OrganizationAccount")
        Account.objects.create(organization=Organization.objects.create(name="Con cuenta"), code="ORG-0007")
        first, second = Organization.objects.create(name="A"), Organization.objects.create(name="B")

        executor = MigrationExecutor(connection)
        executor.migrate(executor.loader.graph.leaf_nodes())
        new = executor.loader.project_state(executor.loader.graph.leaf_nodes()).apps
        rows = new.get_model("staff", "OrganizationAccount").objects.filter(pk__in=[first.pk, second.pk])
        self.assertEqual(sorted(rows.values_list("code", "status", "trial_ends_on")),
                         [("ORG-0008", "ACTIVE", None), ("ORG-0009", "ACTIVE", None)])


class MissingAccountTests(APITestCase):
    def test_an_organization_without_account_gets_one_when_the_backoffice_lists(self):
        # Como una creada por una tarea antigua durante un despliegue rolling (sin la señal).
        org = make_organization("Tardía")
        OrganizationAccount.objects.filter(pk=org.pk).delete()
        self.client.force_login(make_staff("support"))
        rows = self.client.get("/api/backoffice/organizations").json()["results"]
        self.assertIn("Tardía", [r["name"] for r in rows])
        self.assertEqual(OrganizationAccount.objects.get(pk=org.pk).status, OrganizationStatus.TRIAL)
        self.assertEqual(self.client.get("/api/backoffice/dashboard").json()["total"], 1)


@skipUnlessDBFeature("has_select_for_update")
class ExportUnderConcurrentAuditTests(CommittingTestCase):
    def test_an_audited_write_during_the_export_does_not_turn_it_into_a_409(self):
        # La auditoría de la exportación va fuera de su instantánea REPEATABLE READ: si fuera
        # dentro, bloquear la cabeza de la cadena que otro acaba de cambiar daría 40001 (409).
        import threading

        from django.core import serializers as django_serializers

        org = make_organization("Acme")
        self.client.force_login(make_staff("admin"))
        serialize = django_serializers.serialize

        def serialize_while_someone_audits(*args, **kwargs):
            body = serialize(*args, **kwargs)  # la instantánea ya está tomada
            other = threading.Thread(target=lambda: (AuditLog.append(action="x", target_ref="y"), connection.close()))
            other.start()
            other.join()
            return body

        with mock.patch.object(django_serializers, "serialize", serialize_while_someone_audits):
            response = self.client.post(f"/api/backoffice/organizations/{org.uuid}/export")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(list(AuditLog.objects.order_by("seq").values_list("action", flat=True)),
                         ["x", "account.export_requested"])
        self.assertIsNone(AuditLog.first_broken())
