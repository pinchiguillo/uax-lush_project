"""Capa HTTP del backoffice: /api/backoffice/...

Todo pide un rol de staff (common.permissions). Las vistas leen con IsStaff y cada escritura
declara su rol con HasStaffRole, así una acción nueva sin rol queda cerrada.
"""
from uuid import UUID

from drf_spectacular.utils import extend_schema, extend_schema_field, inline_serializer
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework.viewsets import GenericViewSet

from accounts.models import User
from audit.models import AuditLog
from common.api import Pagination
from common.permissions import STAFF_ROLES, HasStaffRole, IsStaff, staff_roles

from . import plans
from .models import StaffPreferences

ANY_STAFF = HasStaffRole(*STAFF_ROLES)


class BackofficeView(APIView):
    permission_classes = [IsStaff]


class BackofficeViewSet(GenericViewSet):
    """Base de los recursos del backoffice: por uuid, paginados y de solo lectura salvo que
    cada @action declare su rol."""

    permission_classes = [IsStaff]
    lookup_field = "uuid"
    pagination_class = Pagination


class BackofficeReasonSerializer(serializers.Serializer):
    # Queda en la auditoría; el frontend lo pide en cada acción con consecuencias.
    reason = serializers.CharField(max_length=2000)


def uuid_param(request, name: str) -> UUID | None:
    """Un filtro ?name=<uuid>; uno mal formado es un 400 y no un 500 al filtrar."""
    value = request.query_params.get(name)
    if not value:
        return None
    try:
        return UUID(value)
    except ValueError:
        raise serializers.ValidationError({name: ["Debe ser un UUID válido."]}) from None


def text_param(request, name: str) -> str:
    """Un filtro de texto ?name=...; un NUL (%00) es un 400 y no un DataError (500) de Postgres."""
    value = request.query_params.get(name, "").strip()
    if "\x00" in value:
        raise serializers.ValidationError({name: ["Contiene un carácter nulo."]})
    return value


def record(request, action: str, target_ref: str, organization=None, reason: str = "", **fields):
    """Apunta en la auditoría una acción del staff. Llamar dentro de la transacción del cambio."""
    return AuditLog.append(action=action, target_ref=target_ref[:120], actor_id=request.user.pk,
                           organization_id=getattr(organization, "pk", organization), reason=reason, **fields)


class BackofficePreferencesSerializer(serializers.ModelSerializer):
    class Meta:
        model = StaffPreferences
        fields = ["theme", "search_organizations", "search_people", "search_invoices"]


class BackofficeStaffUserSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["uuid", "name", "email"]

    def get_name(self, user) -> str:
        return user.get_full_name() or user.username


class BackofficeMeSerializer(BackofficeStaffUserSerializer):
    roles = serializers.SerializerMethodField()
    preferences = serializers.SerializerMethodField()

    class Meta(BackofficeStaffUserSerializer.Meta):
        fields = [*BackofficeStaffUserSerializer.Meta.fields, "roles", "preferences"]

    def get_roles(self, user) -> list[str]:
        return sorted(staff_roles(user))

    @extend_schema_field(BackofficePreferencesSerializer)
    def get_preferences(self, user):
        # Sin fila guardada, las preferencias por defecto (no se crea nada al leer).
        prefs = StaffPreferences.objects.filter(user=user).first() or StaffPreferences(user=user)
        return BackofficePreferencesSerializer(prefs).data


class MeView(BackofficeView):
    def get_permissions(self):
        # Cambiar las preferencias propias es de cualquier staff.
        return [ANY_STAFF()] if self.request.method == "PATCH" else super().get_permissions()

    @extend_schema(responses=BackofficeMeSerializer)
    def get(self, request):
        return Response(BackofficeMeSerializer(request.user).data)

    @extend_schema(request=inline_serializer("BackofficeMeUpdate",{"preferences": BackofficePreferencesSerializer(partial=True)}),
                   responses=BackofficeMeSerializer)
    def patch(self, request):
        prefs = StaffPreferences.objects.filter(user=request.user).first() or StaffPreferences(user=request.user)
        body = request.data if isinstance(request.data, dict) else None
        if body is None:
            raise serializers.ValidationError({"preferences": ["Envía un objeto."]})
        serializer = BackofficePreferencesSerializer(prefs, data=body.get("preferences", {}), partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(BackofficeMeSerializer(request.user).data)


class CatalogView(BackofficeView):
    @extend_schema(responses=inline_serializer("BackofficeCatalog", {
        "plans": inline_serializer("BackofficePlanOption", {
            "code": serializers.ChoiceField(plans.Plan.choices), "warehouses": serializers.IntegerField(),
            "people": serializers.IntegerField(), "price": serializers.IntegerField(),
        }, many=True),
        "provinces": serializers.ListField(child=serializers.CharField()),
        "trial_days": serializers.IntegerField(),
        "owner_transfer_days": serializers.IntegerField(),
        "support_minutes": serializers.ListField(child=serializers.IntegerField()),
        "account_managers": BackofficeStaffUserSerializer(many=True),
    }))
    def get(self, request):
        managers = User.objects.filter(groups__name__in=STAFF_ROLES, is_active=True).distinct().order_by("username")
        return Response({
            "plans": [{"code": code, **limits} for code, limits in plans.PLANS.items()],
            "provinces": plans.PROVINCES,
            "trial_days": plans.TRIAL_DAYS,
            "owner_transfer_days": plans.OWNER_TRANSFER_DAYS,
            "support_minutes": plans.SUPPORT_MINUTES,
            "account_managers": BackofficeStaffUserSerializer(managers, many=True).data,
        })
