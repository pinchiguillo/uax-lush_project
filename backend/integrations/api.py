"""Capa HTTP de las integraciones: las conexiones se configuran."""
from rest_framework import serializers
from rest_framework.routers import SimpleRouter

from common.api import OrgViewSet, UuidSerializer
from organizations.models import OrgRole

from .models import ChannelConnection


class ChannelConnectionSerializer(UuidSerializer):
    # secret_ref lo fija el staff (backoffice) y es el nombre interno de una variable de ECS: la app
    # no lo escribe ni lo ve, solo sabe si ya está configurado.
    secret_configured = serializers.SerializerMethodField()

    class Meta:
        model = ChannelConnection
        fields = ["uuid", "kind", "platform", "status", "settings", "secret_configured", "created_at"]
        read_only_fields = ["created_at"]

    def get_secret_configured(self, connection) -> bool:
        return bool(connection.secret_ref)


class ChannelConnectionViewSet(OrgViewSet):
    write_role = OrgRole.ADMINISTRATOR
    queryset = ChannelConnection.objects.order_by("id")
    serializer_class = ChannelConnectionSerializer


router = SimpleRouter(trailing_slash=False)
router.register("channel-connections", ChannelConnectionViewSet)
