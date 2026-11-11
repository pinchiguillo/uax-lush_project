"""Capa HTTP de las integraciones: las conexiones se configuran y los eventos de salida solo se leen."""
from rest_framework.routers import SimpleRouter

from common.api import UuidReadOnlyViewSet, UuidSerializer, UuidViewSet

from .models import ChannelConnection, OutboxEvent


class ChannelConnectionSerializer(UuidSerializer):
    class Meta:
        model = ChannelConnection
        fields = ["uuid", "kind", "platform", "status", "settings", "secret_ref", "created_at"]
        read_only_fields = ["created_at"]


class OutboxEventSerializer(UuidSerializer):
    class Meta:
        model = OutboxEvent
        fields = [
            "uuid", "topic", "payload", "created_at", "published_at", "attempts", "next_attempt_at", "last_error",
        ]


class ChannelConnectionViewSet(UuidViewSet):
    queryset = ChannelConnection.objects.order_by("id")
    serializer_class = ChannelConnectionSerializer


class OutboxEventViewSet(UuidReadOnlyViewSet):
    queryset = OutboxEvent.objects.order_by("-created_at", "-id")
    serializer_class = OutboxEventSerializer


router = SimpleRouter(trailing_slash=False)
router.register("channel-connections", ChannelConnectionViewSet)
router.register("outbox-events", OutboxEventViewSet)
