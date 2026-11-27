from uuid import uuid4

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
    """Vínculo configurado con una plataforma externa.

    La base de datos no guarda secretos. ``secret_ref`` nombra la variable de entorno
    que los contiene: ECS la inyecta desde AWS Secrets Manager.
    """

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    organization = models.ForeignKey("organizations.Organization", on_delete=models.PROTECT, related_name="+")
    kind = models.CharField(max_length=10, choices=ConnectionKind)
    platform = models.CharField(max_length=30)
    status = models.CharField(max_length=10, choices=ConnectionStatus, default=ConnectionStatus.ACTIVE)
    settings = models.JSONField(default=dict, blank=True)
    secret_ref = models.CharField(max_length=80)
    created_at = models.DateTimeField(default=timezone.now)


class OutboxEvent(models.Model):
    """Mensaje que debe llegar a un sistema externo. Se escribe en la misma transacción que el cambio."""

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    topic = models.CharField(max_length=60)
    payload = models.JSONField()
    created_at = models.DateTimeField(default=timezone.now)
    published_at = models.DateTimeField(null=True, blank=True)
    attempts = models.PositiveSmallIntegerField(default=0)
    next_attempt_at = models.DateTimeField(default=timezone.now)
    last_error = models.TextField(blank=True)

    class Meta:
        indexes = [
            # Solo se indexan las filas pendientes, que siempre son pocas.
            models.Index(
                fields=["next_attempt_at"],
                condition=Q(published_at__isnull=True),
                name="outbox_pending",
            ),
        ]
