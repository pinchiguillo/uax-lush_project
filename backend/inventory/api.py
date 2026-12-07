"""Capa HTTP del inventario.

El stock y los movimientos no se escriben directamente: las cantidades solo cambian con un
movimiento, y esos movimientos los registran los servicios de stock desde las acciones de aquí.
"""
from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from drf_spectacular.utils import extend_schema
from rest_framework import mixins, serializers
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.routers import SimpleRouter

from catalog.models import Product
from common.api import OrgReadOnlyViewSet, OrgViewSet, RecentMixin, UuidRelatedField, UuidSerializer
from common.permissions import require_role
from organizations.models import ROLE_LEVEL, OrgRole
from organizations.services import audit, audit_many
from warehouses.models import Location, Warehouse

from .adjustments import AdjustmentSvc
from .counts import CountSvc
from .imports import ImportSerializer, ImportSvc
from .lots import LotSvc
from .models import CountLine, CountStatus, CycleCount, LotAssignment, StockAdjustment, StockItem, StockMovement, StockPolicy, StockStatus
from .services import StockSvc

QUANTITY = {"max_digits": 14, "decimal_places": 3, "min_value": Decimal("0.001")}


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


class StockAdjustmentSerializer(UuidSerializer):
    movement = serializers.SlugRelatedField(slug_field="uuid", read_only=True)

    class Meta:
        model = StockAdjustment
        fields = [
            "uuid", "stock_item", "delta", "reason", "justification", "proposed_by", "approved_by", "status",
            "rejection_reason", "movement", "created_at", "decided_at",
        ]
        read_only_fields = [
            "proposed_by", "approved_by", "status", "rejection_reason", "created_at", "decided_at",
        ]


class _MovementBody(serializers.Serializer):
    warehouse = UuidRelatedField(queryset=Warehouse.objects.all())
    sku = serializers.CharField()
    quantity = serializers.DecimalField(**QUANTITY)
    reference = serializers.CharField(max_length=60, required=False, allow_blank=True, default="")

    def validate_sku(self, sku):
        # Sin esto un SKU desconocido sería un Product.DoesNotExist (500) dentro del servicio.
        organization = self.context["request"].access.organization
        if not Product.objects.filter(organization=organization, sku=sku).exists():
            raise serializers.ValidationError("SKU desconocido.")
        return sku


class EntrySerializer(_MovementBody):
    location = UuidRelatedField(queryset=Location.objects.all())
    lot_code = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    expires_at = serializers.DateField(required=False, allow_null=True, default=None)


class RelocateSerializer(serializers.Serializer):
    to_location = UuidRelatedField(queryset=Location.objects.all())
    quantity = serializers.DecimalField(**QUANTITY)


class ItemStatusSerializer(serializers.Serializer):
    status = serializers.ChoiceField(choices=StockStatus)


class RejectionSerializer(serializers.Serializer):
    reason = serializers.CharField()


def _warehouse_of_item(item):
    return item.location.zone.warehouse


class StockItemViewSet(OrgReadOnlyViewSet):
    write_role = OrgRole.OPERATOR
    queryset = StockItem.objects.select_related("location__zone__warehouse", "product", "lot").order_by("id")
    serializer_class = StockItemSerializer

    @extend_schema(request=RelocateSerializer, responses={201: StockMovementSerializer})
    @action(detail=True, methods=["post"])
    def relocate(self, request, uuid=None):
        item = self.get_object()
        require_role(request, OrgRole.OPERATOR, _warehouse_of_item(item))
        body = RelocateSerializer(data=request.data, context=self.get_serializer_context())
        body.is_valid(raise_exception=True)
        with transaction.atomic():
            movement = StockSvc().relocate(stock_item_id=item.pk, actor=request.user, **body.validated_data)
            audit("stock.relocate", movement, request.user, request.access.organization,
                  warehouse_id=movement.warehouse_id)
        return Response(StockMovementSerializer(movement, context=self.get_serializer_context()).data, status=201)

    @extend_schema(request=ImportSerializer, responses={201: None})
    @action(detail=False, methods=["post"], url_path="import")
    def import_items(self, request):
        """Alta de artículos en bloque: categoría, producto, política y entrada. Si una fila falla, no se guarda ninguna."""
        # Como el catálogo y las políticas: MANAGER en la organización y en cada almacén.
        require_role(request, OrgRole.MANAGER)
        svc = ImportSvc(self.get_serializer_context())
        rows = svc.check(svc.parse(request.data))
        for warehouse in {row["warehouse"] for row in rows}:
            require_role(request, OrgRole.MANAGER, warehouse)
        return Response({"created": svc.import_items(rows, request.user)}, status=201)

    @extend_schema(request=ItemStatusSerializer, responses={200: StockItemSerializer})
    @action(detail=True, methods=["post"], url_path="status")
    def set_status(self, request, uuid=None):
        item = self.get_object()
        warehouse = _warehouse_of_item(item)
        require_role(request, OrgRole.OPERATOR, warehouse)
        body = ItemStatusSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        with transaction.atomic():
            item = StockSvc().set_item_status(item, body.validated_data["status"], request.user)
            audit("stock.status", item, request.user, request.access.organization, warehouse_id=warehouse.pk)
        return Response(self.get_serializer(item).data)


class StockPolicyViewSet(OrgViewSet):
    write_role = OrgRole.MANAGER
    queryset = StockPolicy.objects.select_related("product", "warehouse").order_by("id")
    serializer_class = StockPolicySerializer


class StockMovementViewSet(RecentMixin, OrgReadOnlyViewSet):
    write_role = OrgRole.OPERATOR
    # ?since: los movimientos desde esa fecha. Todos son histórico.
    recent_fields = ("occurred_at",)
    queryset = StockMovement.objects.select_related(
        "warehouse", "product", "lot", "from_location", "to_location", "actor"
    ).order_by("-occurred_at", "-id")
    serializer_class = StockMovementSerializer

    @extend_schema(request=EntrySerializer, responses={201: StockMovementSerializer})
    @action(detail=False, methods=["post"])
    def entries(self, request):
        body = EntrySerializer(data=request.data, context=self.get_serializer_context())
        body.is_valid(raise_exception=True)
        warehouse = body.validated_data["warehouse"]
        require_role(request, OrgRole.OPERATOR, warehouse)
        with transaction.atomic():
            movement = StockSvc().register_entry(actor=request.user, **body.validated_data)
            audit("stock.entry", movement, request.user, request.access.organization, warehouse_id=warehouse.pk)
        return Response(self.get_serializer(movement).data, status=201)

    @extend_schema(request=_MovementBody, responses={201: StockMovementSerializer(many=True)})
    @action(detail=False, methods=["post"])
    def exits(self, request):
        body = _MovementBody(data=request.data, context=self.get_serializer_context())
        body.is_valid(raise_exception=True)
        warehouse = body.validated_data["warehouse"]
        require_role(request, OrgRole.OPERATOR, warehouse)
        with transaction.atomic():
            movements = StockSvc().register_exit(actor=request.user, **body.validated_data)
            # Una entrada por ubicación de origen, con una sola vuelta por la cabeza de la auditoría.
            audit_many("stock.exit", [(m, warehouse.pk) for m in movements], request.user, request.access.organization)
        return Response(self.get_serializer(movements, many=True).data, status=201)


class StockAdjustmentViewSet(mixins.CreateModelMixin, OrgReadOnlyViewSet):
    """Propone un OPERATOR; si quien propone es MANAGER del almacén, se aplica en el acto."""

    write_role = OrgRole.OPERATOR
    queryset = StockAdjustment.objects.select_related("stock_item__location__zone__warehouse").order_by("-id")
    serializer_class = StockAdjustmentSerializer

    def create(self, request, *args, **kwargs):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        data = serializer.validated_data
        warehouse = _warehouse_of_item(data["stock_item"])
        require_role(request, OrgRole.OPERATOR, warehouse)
        adjustment = AdjustmentSvc().propose(
            item=data["stock_item"], delta=data["delta"], reason=data["reason"],
            justification=data["justification"], actor=request.user, organization=request.access.organization,
            apply_now=request.access.level(warehouse.pk) >= ROLE_LEVEL[OrgRole.MANAGER],
        )
        return Response(self.get_serializer(adjustment).data, status=201)

    @extend_schema(request=None, responses={200: StockAdjustmentSerializer})
    @action(detail=True, methods=["post"])
    def approve(self, request, uuid=None):
        adjustment = self.get_object()
        require_role(request, OrgRole.MANAGER, _warehouse_of_item(adjustment.stock_item))
        decided = AdjustmentSvc().approve(adjustment, request.user, request.access.organization)
        return Response(self.get_serializer(decided).data)

    @extend_schema(request=RejectionSerializer, responses={200: StockAdjustmentSerializer})
    @action(detail=True, methods=["post"])
    def reject(self, request, uuid=None):
        adjustment = self.get_object()
        require_role(request, OrgRole.MANAGER, _warehouse_of_item(adjustment.stock_item))
        body = RejectionSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        decided = AdjustmentSvc().reject(
            adjustment, request.user, request.access.organization, body.validated_data["reason"]
        )
        return Response(self.get_serializer(decided).data)


class LotAssignmentSerializer(UuidSerializer):
    lot = serializers.SlugRelatedField(source="stock_item.lot", slug_field="uuid", read_only=True)
    warehouse = serializers.SlugRelatedField(source="stock_item.location.zone.warehouse", slug_field="uuid", read_only=True)

    class Meta:
        model = LotAssignment
        fields = ["uuid", "stock_item", "lot", "warehouse", "quantity", "assigned_by", "created_at", "released_at"]
        read_only_fields = fields


class LotAssignmentViewSet(OrgReadOnlyViewSet):
    write_role = OrgRole.OPERATOR
    queryset = LotAssignment.objects.select_related(
        "stock_item__lot", "stock_item__location__zone__warehouse", "assigned_by"
    ).order_by("-id")
    serializer_class = LotAssignmentSerializer

    @extend_schema(request=None, responses={200: LotAssignmentSerializer})
    @action(detail=True, methods=["post"])
    def release(self, request, uuid=None):
        assignment = self.get_object()
        require_role(request, OrgRole.OPERATOR, _warehouse_of_item(assignment.stock_item))
        return Response(self.get_serializer(LotSvc().release(assignment, request.user)).data)


class CountLineSerializer(UuidSerializer):
    class Meta:
        model = CountLine
        fields = ["uuid", "location", "product", "lot", "expected_qty", "counted_qty"]
        read_only_fields = fields


class CycleCountSerializer(UuidSerializer):
    scope_fields = ("warehouse",)
    lines = CountLineSerializer(many=True, read_only=True)

    class Meta:
        model = CycleCount
        fields = [
            "uuid", "warehouse", "code", "zone", "aisle", "status", "rejection_reason", "counted_by", "created_at",
            "lines",
        ]
        read_only_fields = ["status", "rejection_reason", "counted_by", "created_at"]
        # El UNIQUE (almacén, código) lo prueba UuidSerializer y lo informa en `code`; el validador de DRF lo daría como non_field.
        validators = []

    def create(self, validated_data):
        # La foto de las líneas la toma el servicio: el cliente no las escribe.
        return CountSvc().start(actor=self.context["request"].user, **validated_data)


class RejectedCountSerializer(CycleCountSerializer):
    # Vacío si no quedaba nada que repetir en el almacén (CountSvc.reject).
    recount = serializers.UUIDField(read_only=True, allow_null=True)

    class Meta(CycleCountSerializer.Meta):
        fields = [*CycleCountSerializer.Meta.fields, "recount"]


class SubmitCountSerializer(serializers.Serializer):
    quantities = serializers.DictField(child=serializers.DecimalField(max_digits=14, decimal_places=3, min_value=0))


class CycleCountViewSet(RecentMixin, OrgViewSet):
    # ?since: los recuentos sin resolver y los empezados desde esa fecha.
    recent_fields = ("created_at",)
    open_q = Q(status__in=[CountStatus.OPEN, CountStatus.PENDING_APPROVAL])
    # Las líneas salen de la foto y el estado lo cambian las acciones: no se edita ni se borra.
    http_method_names = ["get", "post", "head", "options"]
    write_role = OrgRole.OPERATOR
    queryset = CycleCount.objects.select_related("warehouse", "zone").prefetch_related("lines").order_by("-id")
    serializer_class = CycleCountSerializer

    def perform_create(self, serializer):
        # El rol se exige antes de empezar: el servicio toma bloqueos y escribe.
        require_role(self.request, OrgRole.OPERATOR, serializer.validated_data["warehouse"])
        serializer.save()

    @extend_schema(request=SubmitCountSerializer, responses={200: CycleCountSerializer})
    @action(detail=True, methods=["post"])
    def submit(self, request, uuid=None):
        count = self.get_object()
        require_role(request, OrgRole.OPERATOR, count.warehouse)
        body = SubmitCountSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        return Response(self.get_serializer(
            CountSvc().submit(count, body.validated_data["quantities"], request.user)
        ).data)

    @extend_schema(request=None, responses={200: CycleCountSerializer})
    @action(detail=True, methods=["post"])
    def approve(self, request, uuid=None):
        count = self.get_object()
        require_role(request, OrgRole.MANAGER, count.warehouse)
        return Response(self.get_serializer(CountSvc().approve(count, request.user)).data)

    @extend_schema(request=RejectionSerializer, responses={200: RejectedCountSerializer})
    @action(detail=True, methods=["post"])
    def reject(self, request, uuid=None):
        count = self.get_object()
        require_role(request, OrgRole.MANAGER, count.warehouse)
        body = RejectionSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        rejected, recount = CountSvc().reject(count, request.user, body.validated_data["reason"])
        rejected.recount = recount.uuid if recount else None
        return Response(RejectedCountSerializer(rejected, context=self.get_serializer_context()).data)


router = SimpleRouter(trailing_slash=False)
router.register("stock-items", StockItemViewSet)
router.register("stock-policies", StockPolicyViewSet)
router.register("stock-movements", StockMovementViewSet)
router.register("stock-adjustments", StockAdjustmentViewSet)
router.register("cycle-counts", CycleCountViewSet)
router.register("lot-assignments", LotAssignmentViewSet)
