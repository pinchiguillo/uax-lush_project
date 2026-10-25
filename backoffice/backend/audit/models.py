import hashlib
import json
from datetime import UTC
from uuid import uuid4

from django.conf import settings
from django.db import models, transaction
from django.utils import timezone

from warehouses.models import Warehouse

GENESIS = "0" * 64


class AppendOnlyError(Exception):
    pass


class AuditLogQuerySet(models.QuerySet):
    def update(self, **kwargs):
        raise AppendOnlyError("The audit log is append only")

    def delete(self):
        raise AppendOnlyError("The audit log is append only")


class AuditHead(models.Model):
    """Single row with the last entry of the chain. Locking it serialises the appends."""

    id = models.PositiveSmallIntegerField(primary_key=True, default=1)
    last_seq = models.BigIntegerField(default=0)
    last_hash = models.CharField(max_length=64, default=GENESIS)


class AuditLog(models.Model):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    seq = models.BigIntegerField(unique=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    warehouse = models.ForeignKey(Warehouse, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    action = models.CharField(max_length=60)
    target_ref = models.CharField(max_length=120)
    occurred_at = models.DateTimeField(default=timezone.now)
    prev_hash = models.CharField(max_length=64)
    hash = models.CharField(max_length=64, unique=True)

    objects = AuditLogQuerySet.as_manager()

    def save(self, *args, **kwargs):
        if not self._state.adding:
            raise AppendOnlyError("The audit log is append only")
        super().save(*args, **kwargs)

    def delete(self, *args, **kwargs):
        raise AppendOnlyError("The audit log is append only")

    def compute_hash(self) -> str:
        body = {
            "seq": self.seq,
            "actor": str(self.actor_id) if self.actor_id else None,
            "warehouse": str(self.warehouse_id) if self.warehouse_id else None,
            "action": self.action,
            "target_ref": self.target_ref,
            "occurred_at": self.occurred_at.astimezone(UTC).isoformat(),
            "prev_hash": self.prev_hash,
        }
        return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()

    @classmethod
    @transaction.atomic
    def append(cls, *, action: str, target_ref: str, actor_id=None, warehouse_id=None) -> "AuditLog":
        head = AuditHead.objects.select_for_update().get_or_create(pk=1)[0]
        entry = cls(
            seq=head.last_seq + 1, actor_id=actor_id, warehouse_id=warehouse_id,
            action=action, target_ref=target_ref, prev_hash=head.last_hash,
        )
        entry.hash = entry.compute_hash()
        entry.save()
        head.last_seq, head.last_hash = entry.seq, entry.hash
        head.save(update_fields=["last_seq", "last_hash"])
        return entry

    @classmethod
    def first_broken(cls) -> int | None:
        """Sequence number of the first entry that does not match the chain, or None."""
        expected_prev = GENESIS
        for entry in cls.objects.order_by("seq").iterator():
            if entry.prev_hash != expected_prev or entry.hash != entry.compute_hash():
                return entry.seq
            expected_prev = entry.hash
        return None
