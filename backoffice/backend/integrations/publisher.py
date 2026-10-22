"""Sends pending outbox rows to the connectors. Meant to run in a worker, never in a request."""
import json
import os
from collections.abc import Callable
from datetime import timedelta
from decimal import Decimal

from django.db import transaction
from django.utils import timezone

from .connectors import ConnectorError, EshopConnector, StockLevel, build_connector
from .models import ChannelConnection, ConnectionKind, ConnectionStatus, OutboxEvent

Secrets = Callable[[str], dict]


def env_secrets(secret_ref: str) -> dict:
    return json.loads(os.environ[secret_ref])


def active_connectors(kind: str, secrets: Secrets = env_secrets):
    for connection in ChannelConnection.objects.filter(kind=kind, status=ConnectionStatus.ACTIVE):
        yield build_connector(connection.platform, **connection.settings, **secrets(connection.secret_ref))


def publish_pending(*, limit: int = 100, secrets: Secrets = env_secrets, now=None) -> dict:
    """Tries every pending row that is due. Returns how many were sent and how many failed."""
    now = now or timezone.now()
    sent = failed = 0
    with transaction.atomic():
        rows = (
            OutboxEvent.objects.select_for_update(skip_locked=True)
            .filter(published_at__isnull=True, next_attempt_at__lte=now)
            .order_by("created_at")[:limit]
        )
        for row in rows:
            try:
                _dispatch(row, secrets)
            except (ConnectorError, LookupError) as error:
                row.attempts += 1
                row.last_error = str(error)[:500]
                row.next_attempt_at = now + timedelta(seconds=min(2**row.attempts, 3600))
                failed += 1
            else:
                row.published_at = now
                sent += 1
            row.save(update_fields=["published_at", "attempts", "last_error", "next_attempt_at"])
    return {"sent": sent, "failed": failed}


def _dispatch(row: OutboxEvent, secrets: Secrets) -> None:
    if row.topic != "stock.changed":
        raise LookupError(f"Unknown topic {row.topic}")
    level = StockLevel(
        sku=row.payload["sku"],
        warehouse_code=row.payload["warehouse_code"],
        available=Decimal(row.payload["available"]),
    )
    for connector in active_connectors(ConnectionKind.ESHOP, secrets):
        if not isinstance(connector, EshopConnector):
            raise LookupError(f"{connector.platform} is not a sales channel")
        connector.sync_inventory(level)
