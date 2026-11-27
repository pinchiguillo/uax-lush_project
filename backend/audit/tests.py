from datetime import UTC, datetime
from importlib import import_module

from django.test import TestCase

from audit.models import AuditLog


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
