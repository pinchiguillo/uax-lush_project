"""Capa HTTP del backoffice: /api/backoffice/...

Todo pide un rol de staff (common.permissions). Las vistas leen con IsStaff y cada escritura
declara su rol con HasStaffRole, así una acción nueva sin rol queda cerrada.
"""
from drf_spectacular.utils import extend_schema, extend_schema_field, inline_serializer
from rest_framework import serializers
from rest_framework.response import Response
from rest_framework.views import APIView

from accounts.models import User
from common.permissions import STAFF_ROLES, HasStaffRole, IsStaff, staff_roles

from . import plans
from .models import StaffPreferences

ANY_STAFF = HasStaffRole(*STAFF_ROLES)


class BackofficeView(APIView):
    permission_classes = [IsStaff]


class PreferencesSerializer(serializers.ModelSerializer):
    class Meta:
        model = StaffPreferences
        fields = ["theme", "search_organizations", "search_people", "search_invoices"]


class StaffUserSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ["uuid", "name", "email"]

    def get_name(self, user) -> str:
        return user.get_full_name() or user.username


class MeSerializer(StaffUserSerializer):
    roles = serializers.SerializerMethodField()
    preferences = serializers.SerializerMethodField()

    class Meta(StaffUserSerializer.Meta):
        fields = [*StaffUserSerializer.Meta.fields, "roles", "preferences"]

    def get_roles(self, user) -> list[str]:
        return sorted(staff_roles(user))

    @extend_schema_field(PreferencesSerializer)
    def get_preferences(self, user):
        # Sin fila guardada, las preferencias por defecto (no se crea nada al leer).
        prefs = StaffPreferences.objects.filter(user=user).first() or StaffPreferences(user=user)
        return PreferencesSerializer(prefs).data


class MeView(BackofficeView):
    def get_permissions(self):
        # Cambiar las preferencias propias es de cualquier staff.
        return [ANY_STAFF()] if self.request.method == "PATCH" else super().get_permissions()

    @extend_schema(responses=MeSerializer)
    def get(self, request):
        return Response(MeSerializer(request.user).data)

    @extend_schema(request=inline_serializer("MeUpdate", {"preferences": PreferencesSerializer(partial=True)}),
                   responses=MeSerializer)
    def patch(self, request):
        prefs = StaffPreferences.objects.filter(user=request.user).first() or StaffPreferences(user=request.user)
        serializer = PreferencesSerializer(prefs, data=request.data.get("preferences", {}), partial=True)
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(MeSerializer(request.user).data)


class CatalogView(BackofficeView):
    @extend_schema(responses=inline_serializer("Catalog", {
        "plans": inline_serializer("PlanOption", {
            "code": serializers.ChoiceField(plans.Plan.choices), "warehouses": serializers.IntegerField(),
            "people": serializers.IntegerField(), "price": serializers.IntegerField(),
        }, many=True),
        "provinces": serializers.ListField(child=serializers.CharField()),
        "trial_days": serializers.IntegerField(),
        "owner_transfer_days": serializers.IntegerField(),
        "support_minutes": serializers.ListField(child=serializers.IntegerField()),
        "account_managers": StaffUserSerializer(many=True),
    }))
    def get(self, request):
        managers = User.objects.filter(groups__name__in=STAFF_ROLES, is_active=True).distinct().order_by("username")
        return Response({
            "plans": [{"code": code, **limits} for code, limits in plans.PLANS.items()],
            "provinces": plans.PROVINCES,
            "trial_days": plans.TRIAL_DAYS,
            "owner_transfer_days": plans.OWNER_TRANSFER_DAYS,
            "support_minutes": plans.SUPPORT_MINUTES,
            "account_managers": StaffUserSerializer(managers, many=True).data,
        })
