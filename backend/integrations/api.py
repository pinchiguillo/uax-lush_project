"""Capa HTTP de las integraciones: las conexiones se configuran."""
from rest_framework.routers import SimpleRouter

from common.api import OrgViewSet, UuidSerializer
from organizations.models import OrgRole

from .models import ChannelConnection


class ChannelConnectionSerializer(UuidSerializer):
    class Meta:
        model = ChannelConnection
        fields = ["uuid", "kind", "platform", "status", "settings", "secret_ref", "created_at"]
        read_only_fields = ["created_at"]


class ChannelConnectionViewSet(OrgViewSet):
    write_role = OrgRole.ADMINISTRATOR
    queryset = ChannelConnection.objects.order_by("id")
    serializer_class = ChannelConnectionSerializer


router = SimpleRouter(trailing_slash=False)
router.register("channel-connections", ChannelConnectionViewSet)
