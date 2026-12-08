"""Capa HTTP de los pedidos y sus líneas.

El estado del pedido y lo que ocurre en el picking no se escriben desde aquí: los cambia el
ciclo de vida del pedido.
"""
from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.routers import SimpleRouter

from common.api import OrgViewSet, RecentMixin, UuidRelatedField, UuidSerializer
from common.errors import DomainError, status_label
from common.permissions import require_role
from organizations.models import OrgRole
from warehouses.api import check_outbound_dock
from warehouses.models import Warehouse

from .models import Order, OrderLine, OrderStatus
from .services import OrderService

# Tope de pedidos por ola: cada uno reserva sus líneas una a una en la misma petición (F20/F24).
MAX_WAVE_ORDERS = 500


def lock_pending(*order_ids) -> None:
    """Bloquea los pedidos (en orden de pk) y exige PENDING: el estado de la petición pudo cambiar al leerlo."""
    for order in Order.objects.select_for_update(of=("self",)).filter(pk__in=set(order_ids)).order_by("pk"):
        if order.status != OrderStatus.PENDING:
            raise DomainError(f"El pedido está en estado {status_label(order.status)}: solo se puede editar mientras esté pendiente")


def lock_line(line, *extra_order_ids) -> OrderLine:
    """Bloquea el pedido de la línea y la relee: si la movieron mientras tanto, el pedido bloqueado ya no es el suyo."""
    lock_pending(line.order_id, *extra_order_ids)
    try:
        locked = OrderLine.objects.select_for_update(of=("self",)).get(pk=line.pk)
    except OrderLine.DoesNotExist:
        raise DomainError("La línea del pedido ya no existe") from None
    if locked.order_id != line.order_id:
        raise DomainError("La línea del pedido ha cambiado de pedido; inténtalo de nuevo")
    return locked


class OrderSerializer(UuidSerializer):
    class Meta:
        model = Order
        fields = [
            "uuid", "warehouse", "code", "status", "cutoff_at", "destination_address",
            "tracking_reference", "customer", "carrier", "service", "notes", "dock", "shipped_at",
            "channel", "external_id", "created_at",
        ]
        read_only_fields = ["status", "shipped_at", "created_at"]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        warehouse = attrs.get("warehouse") or self.instance.warehouse
        check_outbound_dock(attrs.get("dock", getattr(self.instance, "dock", None)), warehouse)
        return attrs

    @transaction.atomic
    def update(self, instance, validated_data):
        lock_pending(instance.pk)
        # Con la fila ya bloqueada se relee: el objeto de la petición pudo cambiar desde entonces.
        return super().update(Order.objects.get(pk=instance.pk), validated_data)


class OrderLineSerializer(UuidSerializer):
    class Meta:
        model = OrderLine
        fields = ["uuid", "order", "product", "quantity", "weight_kg", "picked_qty", "reserved_item", "packed"]
        read_only_fields = ["picked_qty", "reserved_item", "packed"]

    @transaction.atomic
    def create(self, validated_data):
        lock_pending(validated_data["order"].pk)
        return super().create(validated_data)

    @transaction.atomic
    def update(self, instance, validated_data):
        # Mover la línea a otro pedido exige que los dos estén PENDING.
        locked = lock_line(instance, validated_data.get("order", instance.order).pk)
        return super().update(locked, validated_data)


class WaveSerializer(serializers.Serializer):
    warehouse = UuidRelatedField(queryset=Warehouse.objects.all())
    orders = serializers.ListField(child=serializers.UUIDField(), allow_empty=False, max_length=MAX_WAVE_ORDERS)


class PickingSerializer(serializers.Serializer):
    lines = serializers.DictField(child=serializers.DecimalField(max_digits=14, decimal_places=3, min_value=Decimal(0)))


class ShipSerializer(serializers.Serializer):
    tracking_reference = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")


class OrderViewSet(RecentMixin, OrgViewSet):
    write_role = OrgRole.OPERATOR
    # ?since: los pedidos sin cerrar y los creados o expedidos desde esa fecha.
    recent_fields = ("created_at", "shipped_at")
    open_q = ~Q(status__in=[OrderStatus.SHIPPED, OrderStatus.CANCELLED])
    queryset = Order.objects.select_related("warehouse").order_by("-created_at", "-id")
    serializer_class = OrderSerializer

    def perform_destroy(self, instance):
        with transaction.atomic():
            lock_pending(instance.pk)
            super().perform_destroy(instance)

    def _act(self, request, method, *args):
        order = self.get_object()
        require_role(request, OrgRole.OPERATOR, order.warehouse)
        return Response(self.get_serializer(getattr(OrderService(), method)(order, *args, request.user)).data)

    @extend_schema(request=WaveSerializer, responses={200: OrderSerializer(many=True)})
    @action(detail=False, methods=["post"], url_path="picking-waves")
    def picking_waves(self, request):
        body = WaveSerializer(data=request.data, context={"request": request})
        body.is_valid(raise_exception=True)
        warehouse = body.validated_data["warehouse"]
        require_role(request, OrgRole.OPERATOR, warehouse)
        orders = OrderService().launch_picking_wave(warehouse, body.validated_data["orders"], request.user)
        return Response(self.get_serializer(orders, many=True).data)

    @extend_schema(request=PickingSerializer, responses={200: OrderSerializer})
    @action(detail=True, methods=["post"])
    def picking(self, request, uuid=None):
        body = PickingSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        return self._act(request, "confirm_picking", body.validated_data["lines"])

    @extend_schema(request=None, responses={200: OrderSerializer})
    @action(detail=True, methods=["post"])
    def pack(self, request, uuid=None):
        return self._act(request, "pack")

    @extend_schema(request=ShipSerializer, responses={200: OrderSerializer})
    @action(detail=True, methods=["post"])
    def ship(self, request, uuid=None):
        body = ShipSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        return self._act(request, "ship", body.validated_data["tracking_reference"])

    @extend_schema(request=None, responses={200: OrderSerializer})
    @action(detail=True, methods=["post"])
    def cancel(self, request, uuid=None):
        return self._act(request, "cancel")


class OrderLineViewSet(RecentMixin, OrgViewSet):
    write_role = OrgRole.OPERATOR
    # Las líneas de los mismos pedidos que el listado de pedidos con ?since.
    recent_fields = ("order__created_at", "order__shipped_at")
    open_q = ~Q(order__status__in=[OrderStatus.SHIPPED, OrderStatus.CANCELLED])
    queryset = OrderLine.objects.select_related("order", "product", "reserved_item").order_by("id")
    serializer_class = OrderLineSerializer

    def perform_destroy(self, instance):
        with transaction.atomic():
            super().perform_destroy(lock_line(instance))


router = SimpleRouter(trailing_slash=False)
router.register("orders", OrderViewSet)
router.register("order-lines", OrderLineViewSet)
