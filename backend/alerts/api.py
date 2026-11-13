"""Capa HTTP de las alertas. Solo lectura: las genera el sistema."""
from rest_framework.routers import SimpleRouter

from common.api import UuidReadOnlyViewSet, UuidSerializer

from .models import Alert


class AlertSerializer(UuidSerializer):
    class Meta:
        model = Alert
        fields = ["uuid", "warehouse", "alert_type", "severity", "target_ref", "created_at", "resolved_at"]


class AlertViewSet(UuidReadOnlyViewSet):
    queryset = Alert.objects.select_related("warehouse").order_by("-created_at", "-id")
    serializer_class = AlertSerializer


router = SimpleRouter(trailing_slash=False)
router.register("alerts", AlertViewSet)
