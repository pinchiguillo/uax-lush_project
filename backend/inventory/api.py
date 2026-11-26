"""Capa HTTP del inventario.

El stock y los movimientos son de solo lectura: las cantidades solo cambian con un movimiento,
y esos movimientos los registrarán los servicios de stock.
"""
from rest_framework import serializers
from rest_framework.routers import SimpleRouter

from common.api import OrgReadOnlyViewSet, OrgViewSet, UuidSerializer
from organizations.models import OrgRole

from .models import StockItem, StockMovement, StockPolicy


class StockItemSerializer(UuidSerializer):
    available = serializers.DecimalField(max_digits=14, decimal_places=3, read_only=True)

    class Meta:
        model = StockItem
        fields = ["uuid", "location", "product", "lot", "on_hand", "reserved", "available", "status"]


class StockPolicySerializer(UuidSerializer):
    class Meta:
        model = StockPolicy
        fields = ["uuid", "product", "warehouse", "min_qty", "max_qty"]


class StockMovementSerializer(UuidSerializer):
    class Meta:
        model = StockMovement
        fields = [
            "uuid", "warehouse", "movement_type", "product", "lot", "from_location", "to_location",
            "quantity", "actor", "occurred_at", "reference", "justification",
        ]


class StockItemViewSet(OrgReadOnlyViewSet):
    queryset = StockItem.objects.select_related("location", "product", "lot").order_by("id")
    serializer_class = StockItemSerializer


class StockPolicyViewSet(OrgViewSet):
    write_role = OrgRole.MANAGER
    queryset = StockPolicy.objects.select_related("product", "warehouse").order_by("id")
    serializer_class = StockPolicySerializer


class StockMovementViewSet(OrgReadOnlyViewSet):
    queryset = StockMovement.objects.select_related(
        "warehouse", "product", "lot", "from_location", "to_location", "actor"
    ).order_by("-occurred_at", "-id")
    serializer_class = StockMovementSerializer


router = SimpleRouter(trailing_slash=False)
router.register("stock-items", StockItemViewSet)
router.register("stock-policies", StockPolicyViewSet)
router.register("stock-movements", StockMovementViewSet)
