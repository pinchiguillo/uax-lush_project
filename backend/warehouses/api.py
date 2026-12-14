"""Capa HTTP de los almacenes: almacenes, zonas y ubicaciones."""
from django.db import transaction
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.routers import SimpleRouter

from common.api import OrgViewSet, UuidSerializer
from common.errors import DomainError
from common.permissions import require_role
from inventory.models import StockItem
from inventory.services import StockSvc
from organizations.models import OrgRole
from organizations.services import audit, lock_organization
from staff.plans import limits

from .models import BLOCK_REASON_MAX_LENGTH, Dock, DockDirection, Location, Warehouse, Zone


def check_inbound_dock(dock, warehouse, field: str = "dock"):
    """El muelle de una entrada debe ser de entrada y estar en el almacén que recibe."""
    if dock is not None and (dock.direction != DockDirection.INBOUND or dock.warehouse_id != warehouse.pk):
        raise serializers.ValidationError({field: ["El muelle debe ser de entrada del almacén receptor."]})


def check_outbound_dock(dock, warehouse, field: str = "dock"):
    """El muelle de una salida debe ser de salida y estar en el almacén que envía."""
    if dock is not None and (dock.direction != DockDirection.OUTBOUND or dock.warehouse_id != warehouse.pk):
        raise serializers.ValidationError({field: ["El muelle debe ser de salida del almacén de envío."]})


class WarehouseLayoutSerializer(UuidSerializer):
    class Meta:
        model = Warehouse
        fields = ["layout", "occupancy_warning_pct", "expiry_warning_days", "expiry_critical_days"]

    def validate_layout(self, value):
        if not isinstance(value, dict):
            raise serializers.ValidationError("El plano debe ser un objeto JSON.")
        return value


class WarehouseSerializer(WarehouseLayoutSerializer):
    class Meta(WarehouseLayoutSerializer.Meta):
        fields = ["uuid", "code", "name", "city", "color_index", "is_active", *WarehouseLayoutSerializer.Meta.fields]


class DockSerializer(UuidSerializer):
    class Meta:
        model = Dock
        fields = ["uuid", "warehouse", "code", "direction"]


class ZoneSerializer(UuidSerializer):
    class Meta:
        model = Zone
        fields = ["uuid", "warehouse", "zone_type", "name"]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        warehouse = attrs.get("warehouse")
        # Con ubicaciones (y por tanto con existencias) la zona no cambia de almacén: sus ubicaciones guardan
        # el almacén para su UNIQUE y quedarían con el antiguo. Se mueven una a una, por LocationSerializer.
        if self.instance and warehouse and warehouse != self.instance.warehouse and self.instance.locations.exists():
            raise serializers.ValidationError({"warehouse": ["La zona tiene ubicaciones: no puede cambiar de almacén."]})
        return attrs


class LocationSerializer(UuidSerializer):
    scope_fields = ("warehouse",)

    class Meta:
        model = Location
        fields = [
            "uuid", "zone", "code", "aisle", "module", "level", "max_weight_kg", "volume_m3",
            "status", "block_reason", "blocked_by",
        ]
        # El bloqueo tiene su propia regla (Location.block) y se hará con ella, no escribiendo el campo.
        read_only_fields = ["status", "block_reason", "blocked_by"]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        zone = attrs.get("zone")
        # Mover la ubicación a una zona de otro almacén con existencias sacaría el stock de su almacén.
        if self.instance and zone and zone.warehouse_id != self.instance.zone.warehouse_id and StockItem.objects.filter(
            location=self.instance, on_hand__gt=0
        ).exists():
            raise serializers.ValidationError({"zone": ["La ubicación tiene existencias: no puede pasar a otro almacén."]})
        return attrs


class BlockSerializer(serializers.Serializer):
    # El texto se guarda en la ubicación y vuelve en cada lista de ubicaciones.
    reason = serializers.CharField(max_length=BLOCK_REASON_MAX_LENGTH)


class WarehouseViewSet(OrgViewSet):
    write_role = OrgRole.ADMINISTRATOR
    queryset = Warehouse.objects.order_by("code")
    serializer_class = WarehouseSerializer

    def perform_create(self, serializer):
        require_role(self.request, self.write_role)
        with transaction.atomic():
            org = lock_organization(self.request.access.organization.pk)
            # Cuentan también los inactivos: desactivar uno no libera su plaza.
            if Warehouse.objects.filter(organization=org).count() >= limits(org)["max_warehouses"]:
                raise DomainError("Se ha alcanzado el límite de almacenes del plan.")
            super().perform_create(serializer)

    # El rol del recurso (ADMINISTRATOR) es para el alta y los datos del almacén; el plano y los avisos los ajusta un MANAGER.
    @extend_schema(request=WarehouseLayoutSerializer, responses={200: WarehouseSerializer})
    @action(detail=True, methods=["patch"])
    def layout(self, request, uuid=None):
        warehouse = self.get_object()
        require_role(request, OrgRole.MANAGER, warehouse)
        body = WarehouseLayoutSerializer(warehouse, data=request.data, partial=True, context=self.get_serializer_context())
        body.is_valid(raise_exception=True)
        body.save()
        return Response(self.get_serializer(warehouse).data)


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


class DockViewSet(OrgViewSet):
    write_role = OrgRole.MANAGER
    queryset = Dock.objects.select_related("warehouse").order_by("id")
    serializer_class = DockSerializer


router = SimpleRouter(trailing_slash=False)
router.register("warehouses", WarehouseViewSet)
router.register("zones", ZoneViewSet)
router.register("locations", LocationViewSet)
router.register("docks", DockViewSet)
