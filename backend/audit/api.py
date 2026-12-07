"""Capa HTTP de la auditoría. Solo lectura: el registro no se toca."""
from rest_framework.routers import SimpleRouter

from common.api import OrgReadOnlyViewSet, UuidSerializer

from .models import AuditLog


class AuditLogSerializer(UuidSerializer):
    class Meta:
        model = AuditLog
        # Sin seq ni prev_hash: son de la cadena global y el salto entre dos entradas delata la actividad de
        # las demás organizaciones. El backoffice tiene su propio serializer.
        fields = ["uuid", "actor", "warehouse", "action", "target_ref", "occurred_at", "hash"]


class AuditLogViewSet(OrgReadOnlyViewSet):
    queryset = AuditLog.objects.select_related("actor", "warehouse").order_by("-seq")
    serializer_class = AuditLogSerializer


router = SimpleRouter(trailing_slash=False)
router.register("audit-logs", AuditLogViewSet)
