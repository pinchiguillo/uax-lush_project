from datetime import timedelta
from decimal import Decimal

from django.test import TestCase
from django.utils import timezone

from common.testing import make_location, make_product, make_user, make_warehouse
from integrations.connectors import ConnectorError, EshopConnector, StockLevel, register
from integrations.models import ChannelConnection, OutboxEvent
from integrations.publisher import publish_pending
from inventory.services import StockSvc

D = Decimal


@register
class RecordingEshop(EshopConnector):
    """Test adapter: remembers what it receives, and fails on demand."""

    platform = "recording-eshop"
    received: list[StockLevel] = []
    fail = False

    def __init__(self, **config):
        pass

    def validate_credentials(self):
        return True

    def sync_inventory(self, level):
        if RecordingEshop.fail:
            raise ConnectorError("timeout")
        RecordingEshop.received.append(level)


class OutboxTests(TestCase):
    def setUp(self):
        RecordingEshop.received, RecordingEshop.fail = [], False
        self.user = make_user()
        self.wh = make_warehouse()
        self.loc = make_location(self.wh, "WH1-A-01")
        make_product()
        ChannelConnection.objects.create(kind="ESHOP", platform="recording-eshop", secret_ref="UNUSED")
        self.svc = StockSvc()

    def enter(self, quantity):
        self.svc.register_entry(warehouse=self.wh, sku="SKU-1", quantity=D(quantity), location=self.loc, actor=self.user)

    def run_publisher(self, **kwargs):
        return publish_pending(secrets=lambda ref: {}, **kwargs)

    def test_a_movement_queues_the_absolute_level(self):
        self.enter("10")
        self.svc.register_exit(warehouse=self.wh, sku="SKU-1", quantity=D("4"), actor=self.user)
        payloads = [row.payload for row in OutboxEvent.objects.order_by("created_at")]
        self.assertEqual([p["available"] for p in payloads], ["10.000", "6.000"])
        self.assertEqual(payloads[0]["sku"], "SKU-1")

    def test_the_publisher_sends_pending_rows_once(self):
        self.enter("10")
        self.assertEqual(self.run_publisher(), {"sent": 1, "failed": 0})
        self.assertEqual(RecordingEshop.received, [StockLevel("SKU-1", "WH1", D("10.000"))])
        self.assertEqual(self.run_publisher(), {"sent": 0, "failed": 0})

    def test_a_failure_is_retried_later_with_a_delay(self):
        self.enter("10")
        RecordingEshop.fail = True
        now = timezone.now()
        self.assertEqual(self.run_publisher(now=now), {"sent": 0, "failed": 1})
        row = OutboxEvent.objects.get()
        self.assertEqual((row.attempts, row.last_error, row.published_at), (1, "timeout", None))
        self.assertGreater(row.next_attempt_at, now)

        RecordingEshop.fail = False
        self.assertEqual(self.run_publisher(now=now), {"sent": 0, "failed": 0})  # not due yet
        self.assertEqual(self.run_publisher(now=now + timedelta(minutes=1)), {"sent": 1, "failed": 0})

    def test_a_rolled_back_change_leaves_no_outbox_row(self):
        from django.db import transaction

        try:
            with transaction.atomic():
                self.enter("10")
                raise RuntimeError("something failed after the stock change")
        except RuntimeError:
            pass
        self.assertFalse(OutboxEvent.objects.exists())
