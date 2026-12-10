"""Capa HTTP de las recepciones. Las líneas van anidadas y el estado solo lo cambian las acciones."""
import uuid
from decimal import Decimal

from django.db import transaction
from django.db.models import Q
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers
from rest_framework.decorators import action
from rest_framework.response import Response
from rest_framework.routers import SimpleRouter

from common.api import DocumentSerializer, OrgViewSet, RecentMixin, UuidRelatedField, UuidSerializer
from common.errors import DomainError
from common.permissions import require_role
from organizations.models import OrgRole
from warehouses.api import check_inbound_dock
from warehouses.models import Location

from .models import INCIDENT_REASON_MAX_LENGTH, Reception, ReceptionLine, ReceptionStatus
from .services import ReceptionSvc

QUANTITY = {"max_digits": 14, "decimal_places": 3}
# Tope de líneas por petición: cada una cuesta consultas y las valida el servidor antes de actuar.
MAX_LINES = 500


class ReceptionLineSerializer(UuidSerializer):
    class Meta:
        model = ReceptionLine
        fields = ["uuid", "product", "expected_qty", "received_qty", "lot_code", "expires_at", "putaway_location"]
        read_only_fields = ["received_qty"]
        extra_kwargs = {"expected_qty": {"min_value": Decimal("0.001")}}


class ReceptionSerializer(DocumentSerializer):
    editable_status = ReceptionStatus.EXPECTED
    line_model = ReceptionLine
    location_field = "putaway_location"
    warehouse_field = "warehouse"
    scope_fields = ("warehouse",)
    lines = ReceptionLineSerializer(many=True, max_length=MAX_LINES)

    class Meta:
        model = Reception
        fields = [
            "uuid", "warehouse", "code", "supplier", "dock", "expected_at", "status", "incident_reason",
            "asn", "carrier", "received_at", "received_by", "lines",
        ]
        read_only_fields = ["status", "incident_reason", "received_at", "received_by"]
        # El UNIQUE (almacén, código) lo prueba UuidSerializer y lo informa en `code`; el validador de DRF lo daría como non_field.
        validators = []

    def validate(self, attrs):
        attrs = super().validate(attrs)
        warehouse = attrs.get("warehouse") or self.instance.warehouse
        check_inbound_dock(attrs.get("dock", getattr(self.instance, "dock", None)), warehouse)
        return attrs


class ConfirmLineSerializer(serializers.Serializer):
    line = UuidRelatedField(queryset=ReceptionLine.objects.all())
    received_qty = serializers.DecimalField(min_value=Decimal("0"), **QUANTITY)
    lot_code = serializers.CharField(max_length=40, required=False, allow_blank=True, default="")
    expires_at = serializers.DateField(required=False, allow_null=True, default=None)
    putaway_location = UuidRelatedField(queryset=Location.objects.all())

    def validate_expires_at(self, value):
        # Lo recibido ya caducado no entra como stock; y una fecha pasada en un lote compartido lo dejaría invendible.
        if value is not None and value < timezone.localdate():
            raise serializers.ValidationError("La caducidad no puede ser una fecha pasada.")
        return value


def _canonical_uuid(value: str) -> str:
    # Mayúsculas, sin guiones o entre llaves son el mismo UUID. Lo que no es UUID lo rechaza luego el campo.
    try:
        return str(uuid.UUID(value))
    except ValueError:
        return value


class ConfirmSerializer(serializers.Serializer):
    lines = ConfirmLineSerializer(many=True, allow_empty=False, max_length=MAX_LINES)

    def to_internal_value(self, data):
        # Las repetidas se rechazan antes de resolver ninguna: cada una costaría dos consultas para acabar en un 400.
        lines = data.get("lines") if isinstance(data, dict) else None
        if isinstance(lines, list) and len(lines) <= MAX_LINES:
            # Solo texto: UUIDField acepta también un entero, que este filtro no sabría comparar.
            if any(isinstance(item, dict) and "line" in item and not isinstance(item["line"], str) for item in lines):
                raise serializers.ValidationError({"lines": ["Cada línea se indica con su uuid como texto."]})
            uuids = [
                _canonical_uuid(item["line"]) for item in lines
                if isinstance(item, dict) and isinstance(item.get("line"), str)
            ]
            if len(set(uuids)) != len(uuids):
                raise serializers.ValidationError({"lines": ["Cada línea debe aparecer una sola vez."]})
        return super().to_internal_value(data)


class IncidentSerializer(serializers.Serializer):
    # El texto se guarda en la recepción y vuelve en cada lista y detalle de recepciones.
    reason = serializers.CharField(max_length=INCIDENT_REASON_MAX_LENGTH)


class ReceptionViewSet(RecentMixin, OrgViewSet):
    write_role = OrgRole.OPERATOR
    # ?since: las pendientes y con incidencia, y las previstas o recibidas desde esa fecha.
    recent_fields = ("expected_at", "received_at")
    open_q = ~Q(status=ReceptionStatus.RECEIVED)
    queryset = Reception.objects.select_related("warehouse", "dock").prefetch_related(
        "lines__product", "lines__putaway_location"
    ).order_by("-id")
    serializer_class = ReceptionSerializer

    def perform_destroy(self, instance):
        # Borrar una recepción ya resuelta borraría también su historial.
        # Se comprueba sobre la fila bloqueada: una acción pudo cambiar el estado tras leerla.
        with transaction.atomic():
            locked = Reception.objects.select_for_update(of=("self",)).get(pk=instance.pk)
            if locked.status != ReceptionStatus.EXPECTED:
                raise DomainError("Solo se puede borrar una recepción prevista")
            super().perform_destroy(locked)

    @extend_schema(request=ConfirmSerializer, responses={200: ReceptionSerializer})
    @action(detail=True, methods=["post"])
    def confirm(self, request, uuid=None):
        reception = self.get_object()
        require_role(request, OrgRole.OPERATOR, reception.warehouse)
        body = ConfirmSerializer(data=request.data, context=self.get_serializer_context())
        body.is_valid(raise_exception=True)
        done = ReceptionSvc().confirm(reception, body.validated_data["lines"], request.user)
        return Response(self.get_serializer(done).data)

    @extend_schema(request=IncidentSerializer, responses={200: ReceptionSerializer})
    @action(detail=True, methods=["post"])
    def incident(self, request, uuid=None):
        reception = self.get_object()
        require_role(request, OrgRole.OPERATOR, reception.warehouse)
        body = IncidentSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        done = ReceptionSvc().report_incident(reception, body.validated_data["reason"], request.user)
        return Response(self.get_serializer(done).data)


router = SimpleRouter(trailing_slash=False)
router.register("receptions", ReceptionViewSet)
