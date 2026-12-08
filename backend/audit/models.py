import hashlib
import json
from datetime import UTC
from uuid import uuid4

from django.conf import settings
from django.db import OperationalError, connection, models, transaction
from django.utils import timezone
from rest_framework.exceptions import APIException

from common.append_only import AppendOnlyModel
from warehouses.models import Warehouse

GENESIS = "0" * 64
# Lo más que una transacción espera la cabeza de la cadena (Postgres): mejor un 409 que un worker parado.
LOCK_TIMEOUT = "5s"
LOCK_NOT_AVAILABLE = "55P03"


class AuditHead(models.Model):
    """Fila única con la última entrada de la cadena. Bloquearla serializa las escrituras."""

    id = models.PositiveSmallIntegerField(primary_key=True, default=1)
    last_seq = models.BigIntegerField(default=0)
    last_hash = models.CharField(max_length=64, default=GENESIS)


class AuditHeadBusy(APIException):
    """La cabeza siguió bloqueada más de LOCK_TIMEOUT. La app y el backoffice reintentan este 409 por su texto."""

    status_code = 409
    default_detail = "La operación ha chocado con otra; vuelve a intentarla."
    default_code = "conflict"


class AuditLog(AppendOnlyModel):
    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    seq = models.BigIntegerField(unique=True)
    actor = models.ForeignKey(
        settings.AUTH_USER_MODEL, null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    warehouse = models.ForeignKey(Warehouse, null=True, blank=True, on_delete=models.PROTECT, related_name="+")
    organization = models.ForeignKey(
        "organizations.Organization", null=True, blank=True, on_delete=models.PROTECT, related_name="+"
    )
    action = models.CharField(max_length=60)
    target_ref = models.CharField(max_length=120)
    # Motivo que da el staff al actuar (backoffice). Vacío en lo demás.
    reason = models.TextField(blank=True, default="")
    occurred_at = models.DateTimeField(default=timezone.now)
    prev_hash = models.CharField(max_length=64)
    hash = models.CharField(max_length=64, unique=True)

    # Campos opcionales que entran en el hash solo si tienen valor, así las entradas anteriores
    # conservan el suyo.
    HASHED_IF_SET = ("organization_id", "reason")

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
        for name in self.HASHED_IF_SET:
            if getattr(self, name):
                body[name] = str(getattr(self, name))
        return hashlib.sha256(json.dumps(body, sort_keys=True, separators=(",", ":")).encode()).hexdigest()

    @classmethod
    def append(cls, *, action: str, target_ref: str, actor_id=None, warehouse_id=None, **fields) -> "AuditLog":
        return cls.append_many([dict(
            action=action, target_ref=target_ref, actor_id=actor_id, warehouse_id=warehouse_id, **fields,
        )])[0]

    @classmethod
    def append_many(cls, entries: list[dict]) -> list["AuditLog"]:
        """Añade las entradas en orden con una sola vuelta por la cabeza: un bloqueo, un INSERT y un UPDATE.

        La cabeza es la misma para todas las organizaciones y sigue bloqueada hasta el commit, así que un
        lote se audita al final y de una vez, nunca entrada a entrada dentro de un bucle.
        """
        if not entries:
            return []
        try:
            with transaction.atomic():
                if connection.vendor == "postgresql":
                    # is_local: dura hasta el final de la transacción exterior, en la que la auditoría va la última.
                    with connection.cursor() as cursor:
                        cursor.execute("SELECT set_config('lock_timeout', %s, true)", [LOCK_TIMEOUT])
                head = AuditHead.objects.select_for_update().get_or_create(pk=1)[0]
                chain, prev_hash = [], head.last_hash
                for seq, fields in enumerate(entries, start=head.last_seq + 1):
                    entry = cls(seq=seq, prev_hash=prev_hash, **fields)
                    entry.hash = prev_hash = entry.compute_hash()
                    chain.append(entry)
                cls.objects.bulk_create(chain)
                head.last_seq, head.last_hash = chain[-1].seq, chain[-1].hash
                head.save(update_fields=["last_seq", "last_hash"])
        except OperationalError as error:
            if getattr(error.__cause__, "sqlstate", None) == LOCK_NOT_AVAILABLE:
                raise AuditHeadBusy from error
            raise
        return chain

    @classmethod
    def first_broken(cls) -> int | None:
        """Número de secuencia de la primera entrada que no encaja en la cadena, o None.

        Un cambio dentro de la cadena rompe un hash. Si se borran entradas del final la cadena
        sigue siendo válida, así que la última entrada también se compara con la que guarda
        AuditHead.
        """
        expected_prev, last_seq = GENESIS, 0
        for entry in cls.objects.order_by("seq").iterator():
            if entry.prev_hash != expected_prev or entry.hash != entry.compute_hash():
                return entry.seq
            expected_prev, last_seq = entry.hash, entry.seq
        head = AuditHead.objects.filter(pk=1).first()
        if head and (head.last_seq != last_seq or head.last_hash != expected_prev):
            return last_seq + 1
        return None
