"""Capa HTTP de los almacenes: almacenes, zonas y ubicaciones."""
from rest_framework.routers import SimpleRouter

from common.api import UuidSerializer, UuidViewSet

from .models import Location, Warehouse, Zone


class WarehouseSerializer(UuidSerializer):
    class Meta:
        model = Warehouse
        fields = ["uuid", "code", "name", "city", "color_index"]


class ZoneSerializer(UuidSerializer):
    class Meta:
        model = Zone
        fields = ["uuid", "warehouse", "zone_type", "name"]


class LocationSerializer(UuidSerializer):
    class Meta:
        model = Location
        fields = [
            "uuid", "zone", "code", "aisle", "module", "level", "max_weight_kg", "volume_m3",
            "status", "block_reason", "blocked_by",
        ]
        # El bloqueo tiene su propia regla (Location.block) y se hará con ella, no escribiendo el campo.
        read_only_fields = ["status", "block_reason", "blocked_by"]


class WarehouseViewSet(UuidViewSet):
    queryset = Warehouse.objects.order_by("code")
    serializer_class = WarehouseSerializer


class ZoneViewSet(UuidViewSet):
    queryset = Zone.objects.select_related("warehouse").order_by("id")
    serializer_class = ZoneSerializer


class LocationViewSet(UuidViewSet):
    queryset = Location.objects.select_related("zone", "blocked_by").order_by("code")
    serializer_class = LocationSerializer


router = SimpleRouter(trailing_slash=False)
router.register("warehouses", WarehouseViewSet)
router.register("zones", ZoneViewSet)
router.register("locations", LocationViewSet)
