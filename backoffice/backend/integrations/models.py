import uuid

from django.db import models
from django.db.models import Q
from django.utils import timezone


class ConnectionKind(models.TextChoices):
    ESHOP = "ESHOP"
    LOGISTICS = "LOGISTICS"


class ConnectionStatus(models.TextChoices):
    ACTIVE = "ACTIVE"
    DEGRADED = "DEGRADED"
    REVOKED = "REVOKED"


class ChannelConnection(models.Model):
    """A configured link with an external platform.

    The database keeps no secrets. ``secret_ref`` names the environment variable
    that holds them: ECS injects it from AWS Secrets Manager.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    kind = models.CharField(max_length=10, choices=ConnectionKind)
    platform = models.CharField(max_length=30)
    status = models.CharField(max_length=10, choices=ConnectionStatus, default=ConnectionStatus.ACTIVE)
    settings = models.JSONField(default=dict, blank=True)
    secret_ref = models.CharField(max_length=80)
    created_at = models.DateTimeField(default=timezone.now)


class OutboxEvent(models.Model):
    """Message that must reach an external system. Written in the same transaction as the change."""

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
    topic = models.CharField(max_length=60)
    payload = models.JSONField()
    created_at = models.DateTimeField(default=timezone.now)
    published_at = models.DateTimeField(null=True, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    next_attempt_at = models.DateTimeField(default=timezone.now)
    last_error = models.TextField(blank=True)

    class Meta:
        indexes = [
            # Only the pending rows are indexed, and they are always few.
            models.Index(
                fields=["next_attempt_at"],
                condition=Q(published_at__isnull=True),
                name="outbox_pending",
            ),
        ]
