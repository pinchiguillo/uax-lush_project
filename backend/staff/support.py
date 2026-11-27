"""Sesiones de soporte: el staff mira, en solo lectura y con caducidad, lo que ve una persona del cliente.

La vista del cliente reutiliza el aislamiento de la app (common.tenancy) con el acceso de esa
persona, así soporte ve exactamente sus almacenes y nada más.
"""
from datetime import timedelta

from django.db import transaction
from django.db.models import Count, Q
from django.utils import timezone
from drf_spectacular.utils import extend_schema, inline_serializer
from rest_framework import mixins, serializers, status
from rest_framework.decorators import action
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response

from accounts.models import User
from alerts.models import Alert, Severity
from audit.models import AuditLog
from common.errors import Conflict
from common.permissions import HasStaffRole
from common.tenancy import Access, scoped
from organizations.models import Membership, Organization
from warehouses.models import Warehouse

from . import plans
from .api import BackofficeStaffUserSerializer, BackofficeViewSet, record
from .organizations import occupancy_pct, warehouses_with_occupancy
from .models import SupportSession

SUPPORT = HasStaffRole("staff:support")


class BackofficeSupportSessionSerializer(serializers.ModelSerializer):
    organization = serializers.SlugRelatedField(slug_field="uuid", queryset=Organization.objects.all())
    # La persona del cliente, por su uuid de usuario; validate() comprueba que sea miembro.
    person = serializers.SlugRelatedField(slug_field="uuid", queryset=User.objects.all())
    staff = BackofficeStaffUserSerializer(read_only=True)
    minutes = serializers.ChoiceField(plans.SUPPORT_MINUTES)
    active = serializers.BooleanField(source="is_active", read_only=True)

    class Meta:
        model = SupportSession
        fields = ["uuid", "organization", "person", "staff", "reason", "minutes", "started_at", "ends_at", "ended_at",
                  "active"]
        read_only_fields = ["uuid", "started_at", "ends_at", "ended_at"]

    def validate(self, attrs):
        if not Membership.objects.filter(user=attrs["person"], organization=attrs["organization"]).exists():
            raise serializers.ValidationError({"person": ["The person is not a member of the organization."]})
        return attrs



class SupportSessionViewSet(mixins.CreateModelMixin, mixins.RetrieveModelMixin, BackofficeViewSet):
    serializer_class = BackofficeSupportSessionSerializer

    def get_permissions(self):
        return [SUPPORT()] if self.action == "create" else super().get_permissions()

    def get_queryset(self):
        qs = SupportSession.objects.select_related("organization", "person", "staff")
        if getattr(self, "swagger_fake_view", False):  # al generar el esquema no hay usuario
            return qs.none()
        # Cada staff solo ve sus sesiones: la de otro es un 404.
        return qs.filter(staff=self.request.user)

    def perform_create(self, serializer):
        minutes = serializer.validated_data["minutes"]
        with transaction.atomic():
            session = serializer.save(staff=self.request.user, ends_at=timezone.now() + timedelta(minutes=minutes))
            record(self.request, "support.session_started", str(session.uuid), session.organization,
                   session.reason)

    @extend_schema(request=None, responses=BackofficeSupportSessionSerializer)
    @action(detail=True, methods=["post"], permission_classes=[SUPPORT])
    def end(self, request, uuid=None):
        with transaction.atomic():
            session = SupportSession.objects.select_for_update().get(pk=self.get_object().pk)
            if not session.is_active:
                raise Conflict("The support session is already over.")
            session.ended_at = timezone.now()
            session.save(update_fields=["ended_at"])
            record(request, "support.session_ended", str(session.uuid), session.organization)
        return Response(BackofficeSupportSessionSerializer(session).data)

    @extend_schema(responses=inline_serializer("BackofficeSupportClientView", {
        "person": serializers.UUIDField(),
        "role": serializers.CharField(),
        "warehouses": inline_serializer("BackofficeSupportWarehouse", {
            "uuid": serializers.UUIDField(), "code": serializers.CharField(), "name": serializers.CharField(),
            "city": serializers.CharField(), "color_index": serializers.IntegerField(),
            "role": serializers.CharField(), "occupancy_pct": serializers.FloatField(),
            "occupancy_warning_pct": serializers.IntegerField(),
        }, many=True),
        "alerts": inline_serializer("BackofficeSupportAlerts", {
            "open": serializers.IntegerField(), "critical": serializers.IntegerField()}),
        "activity": inline_serializer("BackofficeSupportActivity", {
            "action": serializers.CharField(), "target_ref": serializers.CharField(),
            "occurred_at": serializers.DateTimeField(), "warehouse": serializers.CharField(allow_null=True),
        }, many=True),
    }))
    @action(detail=True, methods=["get"], permission_classes=[SUPPORT])
    def client(self, request, uuid=None):
        session = self.get_object()
        if not session.is_active:
            raise PermissionDenied("The support session is over.")
        membership = (Membership.objects.prefetch_related("warehouse_access")
                      .filter(user=session.person, organization=session.organization).first())
        if membership is None:
            raise Conflict("The person is no longer a member of the organization.")
        access = Access(organization=session.organization, membership=membership, role=membership.role,
                        warehouse_roles={a.warehouse_id: a.role for a in membership.warehouse_access.all()})
        warehouses = warehouses_with_occupancy(scoped(Warehouse.objects.all(), access)).order_by("code")
        alerts = scoped(Alert.objects.filter(resolved_at__isnull=True), access).aggregate(
            open=Count("pk"), critical=Count("pk", filter=Q(severity=Severity.CRITICAL)))
        activity = scoped(AuditLog.objects.select_related("warehouse"), access).order_by("-seq")[:20]
        return Response({
            "person": session.person.uuid,
            "role": membership.role,
            "warehouses": [{"uuid": w.uuid, "code": w.code, "name": w.name, "city": w.city,
                            "color_index": w.color_index,
                            "role": membership.role if access.is_admin else access.warehouse_roles[w.pk],
                            "occupancy_pct": occupancy_pct(w), "occupancy_warning_pct": w.occupancy_warning_pct}
                           for w in warehouses],
            "alerts": alerts,
            "activity": [{"action": e.action, "target_ref": e.target_ref, "occurred_at": e.occurred_at,
                          "warehouse": e.warehouse.code if e.warehouse else None} for e in activity],
        }, status=status.HTTP_200_OK)
