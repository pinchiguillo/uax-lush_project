from decimal import Decimal

from django.db import connection, transaction
from django.test import TestCase

from audit.models import AppendOnlyError, AuditLog
from common.testing import make_location, make_product, make_user, make_warehouse
from inventory.services import StockSvc

D = Decimal


class AuditLogTests(TestCase):
    def setUp(self):
        self.user = make_user()
        wh = make_warehouse()
        loc = make_location(wh, "WH1-A-01")
        make_product()
        svc = StockSvc()
        svc.register_entry(warehouse=wh, sku="SKU-1", quantity=D("10"), location=loc, actor=self.user)
        svc.register_exit(warehouse=wh, sku="SKU-1", quantity=D("3"), actor=self.user)

    def test_every_movement_is_logged_with_its_actor_in_a_chain(self):
        entries = list(AuditLog.objects.order_by("seq"))
        self.assertEqual([e.seq for e in entries], [1, 2])
        self.assertEqual([e.action for e in entries], ["stock.entry", "stock.exit"])
        self.assertEqual({e.actor_id for e in entries}, {self.user.pk})
        self.assertEqual(entries[1].prev_hash, entries[0].hash)
        self.assertIsNone(AuditLog.first_broken())

    def test_existing_entries_cannot_be_changed_or_deleted_from_code(self):
        entry = AuditLog.objects.first()
        entry.action = "changed"
        with self.assertRaises(AppendOnlyError):
            entry.save()
        with self.assertRaises(AppendOnlyError):
            entry.delete()
        with self.assertRaises(AppendOnlyError):
            AuditLog.objects.all().update(action="x")
        with self.assertRaises(AppendOnlyError):
            AuditLog.objects.all().delete()

    def test_tampering_with_the_database_is_detected_or_refused(self):
        sql = "UPDATE audit_auditlog SET action = 'forged' WHERE seq = 1"
        if connection.vendor == "postgresql":
            with self.assertRaisesMessage(Exception, "append only"), transaction.atomic():
                connection.cursor().execute(sql)
        else:
            connection.cursor().execute(sql)
            self.assertEqual(AuditLog.first_broken(), 1)
