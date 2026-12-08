import threading
from datetime import UTC, datetime
from importlib import import_module
from unittest import mock, skipUnless

from django.db import connection, transaction
from django.test import TestCase
from django.test.utils import CaptureQueriesContext
from rest_framework.test import APITestCase

from audit.models import AuditHeadBusy, AuditLog
from common.testing import (
    CommittingTestCase, audit_writes, make_member, make_organization, make_user, make_warehouse, run_race,
)
from organizations.models import OrgRole


class ReasonHashTests(TestCase):
    def entry(self, **extra):
        return AuditLog(seq=1, action="x.y", target_ref="item:1", prev_hash="0" * 64,
                        occurred_at=datetime(2026, 1, 2, 3, 4, 5, tzinfo=UTC), **extra)

    def test_an_empty_reason_keeps_the_hash_of_older_entries(self):
        # El mismo literal que organizations/tests/test_models.py: entradas sin campos nuevos.
        self.assertEqual(self.entry(reason="").compute_hash(),
                         "075ef0de2e7cf5e1c8b04c32e213f16660f54b4f0b6b83894e3e05040c66d3aa")

    def test_the_reason_is_part_of_the_chain(self):
        entry = AuditLog.append(action="x.y", target_ref="item:1", reason="SOP-0001 la clienta lo pide")
        # La misma entrada sin motivo tendría otro hash: cambiar el motivo rompe la cadena.
        entry.reason = ""
        self.assertNotEqual(entry.compute_hash(), entry.hash)
        entry.reason = "SOP-0001 la clienta lo pide"
        self.assertEqual(AuditLog.objects.get().reason, "SOP-0001 la clienta lo pide")
        self.assertIsNone(AuditLog.first_broken())

    def test_the_reason_column_cannot_be_reverted_once_used(self):
        from django.apps import apps

        revert = import_module("audit.migrations.0003_auditlog_reason").refuse_to_revert
        revert(apps, None)  # sin motivos guardados se puede revertir
        AuditLog.append(action="x.y", target_ref="item:1", reason="motivo")
        with self.assertRaises(RuntimeError):
            revert(apps, None)


class AppendManyTests(TestCase):
    """F5: un lote de entradas pasa una sola vez por la cabeza de la cadena, que es global."""

    def test_a_batch_takes_the_head_once_and_keeps_one_chain_with_single_appends(self):
        AuditLog.append(action="x.y", target_ref="antes")
        with CaptureQueriesContext(connection) as queries:
            batch = AuditLog.append_many([{"action": "x.y", "target_ref": f"item:{n}"} for n in range(3)])
        self.assertEqual(audit_writes(queries), (1, 1))
        self.assertEqual([entry.seq for entry in batch], [2, 3, 4])
        AuditLog.append(action="x.y", target_ref="después")
        self.assertEqual(list(AuditLog.objects.order_by("seq").values_list("target_ref", flat=True)),
                         ["antes", "item:0", "item:1", "item:2", "después"])
        self.assertIsNone(AuditLog.first_broken())

    def test_an_empty_batch_does_not_touch_the_head(self):
        with self.assertNumQueries(0):
            self.assertEqual(AuditLog.append_many([]), [])


@skipUnless(connection.vendor == "postgresql", "lock_timeout solo existe en PostgreSQL")
class HeadLockTimeoutTests(CommittingTestCase):
    def test_waiting_for_the_head_fails_fast_with_the_conflict_the_frontends_retry(self):
        held, done = threading.Event(), threading.Event()

        def holder():
            with transaction.atomic():
                AuditLog.append(action="x.y", target_ref="retiene")
                held.set()
                # Retiene la cabeza hasta que el otro hilo acaba, o 3 s si nada lo corta.
                done.wait(3)

        def waiter():
            held.wait(5)
            try:
                return AuditLog.append(action="x.y", target_ref="espera")
            finally:
                done.set()

        with mock.patch("audit.models.LOCK_TIMEOUT", "100ms"):
            kept, refused = run_race(holder, waiter)
        self.assertIsNone(kept)
        self.assertIsInstance(refused, AuditHeadBusy)
        self.assertEqual((refused.status_code, str(refused.detail)),
                         (409, "La operación ha chocado con otra; vuelve a intentarla."))
        self.assertEqual(list(AuditLog.objects.values_list("target_ref", flat=True)), ["retiene"])
        self.assertIsNone(AuditLog.first_broken())


class TenantAuditApiTests(APITestCase):
    """F15: la auditoría de la organización no deja ver la cadena global (seq, prev_hash ni hash)."""

    def setUp(self):
        org, other = make_organization("Acme"), make_organization("Otra")
        warehouse = make_warehouse("W1", org)
        viewer = make_user("view")
        make_member(viewer, org, OrgRole.VIEWER, {warehouse: OrgRole.VIEWER})
        # Entre las dos de Acme hay dos de otra organización: el salto de seq lo delataría.
        for owner in (org, other, other, org):
            AuditLog.append(action="x.y", target_ref="t", organization_id=owner.pk,
                            warehouse_id=warehouse.pk if owner == org else None)
        self.client.force_login(viewer)
        self.client.credentials(HTTP_X_ORGANIZATION=str(org.uuid))

    def test_entries_and_dashboard_activity_do_not_carry_the_chain(self):
        # Ni el hash: con dos entradas seguidas de la organización (dos «enter») el prev_hash de la segunda es el
        # hash de la primera, y el seq y los pk, enteros pequeños, salen por fuerza bruta.
        rows = self.client.get("/api/audit-logs").json()["results"]
        activity = self.client.get("/api/dashboard").json()["recent_activity"]
        self.assertEqual((len(rows), len(activity)), (2, 2))
        for row in rows + activity:
            self.assertEqual(sorted(row), ["action", "actor", "occurred_at", "target_ref", "uuid", "warehouse"])
