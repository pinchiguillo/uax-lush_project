"""Capa HTTP de los pedidos y sus líneas.

El estado del pedido y lo que ocurre en el picking no se escriben desde aquí: los cambia el
ciclo de vida del pedido.
"""
from rest_framework.routers import SimpleRouter

from common.api import OrgViewSet, UuidSerializer
from organizations.models import OrgRole

from .models import Order, OrderLine


class OrderSerializer(UuidSerializer):
    class Meta:
        model = Order
        fields = [
            "uuid", "warehouse", "code", "status", "cutoff_at", "destination_address",
            "tracking_reference", "channel", "external_id", "created_at",
        ]
        read_only_fields = ["status", "created_at"]


class OrderLineSerializer(UuidSerializer):
    class Meta:
        model = OrderLine
        fields = ["uuid", "order", "product", "quantity", "weight_kg", "picked_qty", "reserved_item", "packed"]
        read_only_fields = ["picked_qty", "reserved_item", "packed"]


class OrderViewSet(OrgViewSet):
    write_role = OrgRole.OPERATOR
    queryset = Order.objects.select_related("warehouse").order_by("-created_at", "-id")
    serializer_class = OrderSerializer


class OrderLineViewSet(OrgViewSet):
    write_role = OrgRole.OPERATOR
    queryset = OrderLine.objects.select_related("order", "product", "reserved_item").order_by("id")
    serializer_class = OrderLineSerializer


router = SimpleRouter(trailing_slash=False)
router.register("orders", OrderViewSet)
router.register("order-lines", OrderLineViewSet)
