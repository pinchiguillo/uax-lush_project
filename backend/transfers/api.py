"""Capa HTTP de los traspasos. Las líneas van anidadas y el estado solo lo cambian las acciones."""
from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.routers import SimpleRouter

from common.api import DocumentSerializer, OrgViewSet, RecentMixin, UuidSerializer
from common.errors import DomainError
from common.permissions import require_role
from organizations.models import OrgRole
from warehouses.api import check_inbound_dock

from .models import Transfer, TransferLine, TransferStatus
from .services import TransferSvc

# Tope de líneas por petición: cada una cuesta consultas y se validan antes de comprobar el rol.
MAX_LINES = 500


class TransferLineSerializer(UuidSerializer):
    class Meta:
        model = TransferLine
        fields = ["uuid", "product", "quantity", "target_location", "reserved_item"]
        read_only_fields = ["reserved_item"]
        extra_kwargs = {"quantity": {"min_value": Decimal("0.001")}}


class TransferSerializer(DocumentSerializer):
    editable_status = TransferStatus.DRAFT
    line_model = TransferLine
    location_field = "target_location"
    warehouse_field = "target_warehouse"
    scope_fields = ("source_warehouse",)
    lines = TransferLineSerializer(many=True, max_length=MAX_LINES)

    def get_validators(self):
        # Sin el UniqueTogetherValidator que DRF genera para (source_warehouse, code): el UNIQUE lo prueba
        # validate_constraints, después del rol de escritura y con el error en `code`.
        return []

    class Meta:
        model = Transfer
        fields = [
            "uuid", "code", "source_warehouse", "target_warehouse", "status", "pickup_at", "expected_arrival_at",
            "inbound_dock", "carrier", "vehicle_type", "instructions", "created_by", "created_at", "lines",
        ]
        read_only_fields = ["status", "created_by", "created_at"]

    def validate(self, attrs):
        attrs = super().validate(attrs)
        target = attrs.get("target_warehouse") or self.instance.target_warehouse
        check_inbound_dock(attrs.get("inbound_dock", getattr(self.instance, "inbound_dock", None)), target, "inbound_dock")
        return attrs


class IssueSerializer(serializers.Serializer):
    line = serializers.UUIDField()
    level = serializers.ChoiceField(choices=["error", "warning"])
    code = serializers.ChoiceField(choices=["exceeds_available", "below_min"])


class TransferViewSet(RecentMixin, OrgViewSet):
    # ?since: los traspasos sin cerrar y los creados o recogidos desde esa fecha (no guardan la de llegada).
    recent_fields = ("created_at", "pickup_at")
    open_q = ~Q(status__in=[TransferStatus.RECEIVED, TransferStatus.CANCELLED])
    # Crear y editar piden MANAGER en origen (lo comprueba el recurso); cada acción pide el suyo.
    write_role = OrgRole.MANAGER
    queryset = Transfer.objects.select_related("source_warehouse", "target_warehouse").prefetch_related(
        "lines__product", "lines__target_location", "lines__reserved_item"
    ).order_by("-id")
    serializer_class = TransferSerializer

    def perform_create(self, serializer):
        with transaction.atomic():
            self._check_write(serializer.save(created_by=self.request.user), creating=True)

    def perform_destroy(self, instance):
        # Borrar un traspaso con reservas o stock en camino dejaría ese stock sin dueño.
        # Se comprueba sobre la fila bloqueada: una acción pudo cambiar el estado tras leerla.
        with transaction.atomic():
            locked = Transfer.objects.select_for_update(of=("self",)).get(pk=instance.pk)
            if locked.status != TransferStatus.DRAFT:
                raise DomainError("Solo se puede borrar un traspaso en borrador")
            super().perform_destroy(locked)

    def _act(self, request, role, side, method):
        transfer = self.get_object()
        require_role(request, role, getattr(transfer, f"{side}_warehouse"))
        return Response(self.get_serializer(getattr(TransferSvc(), method)(transfer, request.user)).data)

    @extend_schema(responses={200: IssueSerializer(many=True)})
    @action(detail=True, methods=["get"])
    def validate(self, request, uuid=None):
        transfer = self.get_object()
        require_role(request, OrgRole.MANAGER, transfer.source_warehouse)
        return Response(TransferSvc().validate_lines(transfer))

    @extend_schema(request=None, responses={200: TransferSerializer})
    @action(detail=True, methods=["post"])
    def confirm(self, request, uuid=None):
        return self._act(request, OrgRole.MANAGER, "source", "confirm")

    @extend_schema(request=None, responses={200: TransferSerializer})
    @action(detail=True, methods=["post"], url_path="pick-up")
    def pick_up(self, request, uuid=None):
        return self._act(request, OrgRole.OPERATOR, "source", "pick_up")

    @extend_schema(request=None, responses={200: TransferSerializer})
    @action(detail=True, methods=["post"])
    def receive(self, request, uuid=None):
        return self._act(request, OrgRole.OPERATOR, "target", "receive")

    @extend_schema(request=None, responses={200: TransferSerializer})
    @action(detail=True, methods=["post"])
    def cancel(self, request, uuid=None):
        return self._act(request, OrgRole.MANAGER, "source", "cancel")


router = SimpleRouter(trailing_slash=False)
router.register("transfers", TransferViewSet)
