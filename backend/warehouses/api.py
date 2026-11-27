"""Capa HTTP de los almacenes: almacenes, zonas y ubicaciones."""
from django.db import transaction
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.routers import SimpleRouter

from common.api import OrgViewSet, UuidSerializer
from common.permissions import require_role
from inventory.services import StockSvc
from organizations.models import OrgRole
from organizations.services import audit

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


class BlockSerializer(serializers.Serializer):
    reason = serializers.CharField()


class WarehouseViewSet(OrgViewSet):
    write_role = OrgRole.ADMINISTRATOR
    queryset = Warehouse.objects.order_by("code")
    serializer_class = WarehouseSerializer


class ZoneViewSet(OrgViewSet):
    write_role = OrgRole.MANAGER
    queryset = Zone.objects.select_related("warehouse").order_by("id")
    serializer_class = ZoneSerializer


class LocationViewSet(OrgViewSet):
    write_role = OrgRole.MANAGER
    queryset = Location.objects.select_related("zone", "blocked_by").order_by("code")
    serializer_class = LocationSerializer

    # Bloquear y desbloquear lo hace un OPERATOR: el rol de escritura del recurso (MANAGER) es para el trazado.
    @extend_schema(request=BlockSerializer, responses={200: LocationSerializer})
    @action(detail=True, methods=["post"])
    def block(self, request, uuid=None):
        location = self.get_object()
        warehouse = location.zone.warehouse
        require_role(request, OrgRole.OPERATOR, warehouse)
        body = BlockSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        with transaction.atomic():
            StockSvc().block_location(location=location, reason=body.validated_data["reason"], actor=request.user)
            audit("location.block", location, request.user, request.access.organization, warehouse_id=warehouse.pk)
        return Response(self.get_serializer(location).data)

    @extend_schema(request=None, responses={200: LocationSerializer})
    @action(detail=True, methods=["post"])
    def unblock(self, request, uuid=None):
        location = self.get_object()
        warehouse = location.zone.warehouse
        require_role(request, OrgRole.OPERATOR, warehouse)
        with transaction.atomic():
            StockSvc().unblock_location(location=location, actor=request.user)
            audit("location.unblock", location, request.user, request.access.organization, warehouse_id=warehouse.pk)
        return Response(self.get_serializer(location).data)


router = SimpleRouter(trailing_slash=False)
router.register("warehouses", WarehouseViewSet)
router.register("zones", ZoneViewSet)
router.register("locations", LocationViewSet)
