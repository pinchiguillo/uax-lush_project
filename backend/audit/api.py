"""Capa HTTP de la auditoría. Solo lectura: el registro no se toca."""
from rest_framework.routers import SimpleRouter

from common.api import UuidReadOnlyViewSet, UuidSerializer

from .models import AuditLog


class AuditLogSerializer(UuidSerializer):
    class Meta:
        model = AuditLog
        fields = ["uuid", "seq", "actor", "warehouse", "action", "target_ref", "occurred_at", "prev_hash", "hash"]


class AuditLogViewSet(UuidReadOnlyViewSet):
    queryset = AuditLog.objects.select_related("actor", "warehouse").order_by("-seq")
    serializer_class = AuditLogSerializer


router = SimpleRouter(trailing_slash=False)
router.register("audit-logs", AuditLogViewSet)
