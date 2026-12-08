"""Capa HTTP de la auditoría. Solo lectura: el registro no se toca."""
from rest_framework.routers import SimpleRouter

from common.api import OrgReadOnlyViewSet, UuidSerializer

from .models import AuditLog


class AuditLogSerializer(UuidSerializer):
    class Meta:
        model = AuditLog
        # Nada de la cadena global: el salto de seq delata la actividad de las demás organizaciones, y con el hash
        # de dos entradas seguidas el seq sale por fuerza bruta. El backoffice tiene su propio serializer.
        fields = ["uuid", "actor", "warehouse", "action", "target_ref", "occurred_at"]


class AuditLogViewSet(OrgReadOnlyViewSet):
    queryset = AuditLog.objects.select_related("actor", "warehouse").order_by("-seq")
    serializer_class = AuditLogSerializer


router = SimpleRouter(trailing_slash=False)
router.register("audit-logs", AuditLogViewSet)
