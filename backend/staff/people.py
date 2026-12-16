"""Personas de los clientes en el backoffice: directorio, acciones sobre su acceso e invitaciones.

Las acciones de acceso tocan Cognito (accounts.cognito_admin) al final de la transacción: si
Cognito falla, el 503 deshace también el cambio local y su auditoría.
"""
from django.db import models, transaction
from django.db.models import Max, Prefetch, Q
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_field
from rest_framework import mixins, serializers
from rest_framework.decorators import action
from rest_framework.exceptions import APIException
from rest_framework.response import Response

from accounts import cognito_admin
from accounts.models import User
from audit.models import AuditLog
from common.errors import Conflict
from common.permissions import HasStaffRole, staff_roles
from organizations.models import (
    Invitation, InvitationStatus, LegalChangeRequest, LegalChangeStatus, Membership, WarehouseAccess,
)
from organizations.services import AccessSvc

from .api import BackofficeReasonSerializer, BackofficeViewSet, record, text_param

SUPPORT = HasStaffRole("staff:support")


class PersonStatus(models.TextChoices):
    ACTIVE = "ACTIVE"
    BLOCKED = "BLOCKED"


class BackofficeWarehouseGrantSerializer(serializers.ModelSerializer):
    uuid = serializers.UUIDField(source="warehouse.uuid")
    code = serializers.CharField(source="warehouse.code")
    color_index = serializers.IntegerField(source="warehouse.color_index")

    class Meta:
        model = WarehouseAccess
        fields = ["uuid", "code", "color_index", "role"]


class BackofficePersonMembershipSerializer(serializers.ModelSerializer):
    organization = serializers.UUIDField(source="organization.uuid")
    organization_name = serializers.CharField(source="organization.name")
    warehouses = BackofficeWarehouseGrantSerializer(source="warehouse_access", many=True)

    class Meta:
        model = Membership
        fields = ["organization", "organization_name", "role", "job_title", "last_access_at", "warehouses"]


class BackofficePersonSerializer(serializers.ModelSerializer):
    name = serializers.SerializerMethodField()
    status = serializers.SerializerMethodField()
    last_access_at = serializers.DateTimeField(allow_null=True)
    memberships = BackofficePersonMembershipSerializer(many=True)

    class Meta:
        model = User
        fields = ["uuid", "name", "email", "status", "date_joined", "last_access_at", "memberships"]

    def get_name(self, user) -> str:
        return user.get_full_name() or user.username

    @extend_schema_field(serializers.ChoiceField(PersonStatus.choices))
    def get_status(self, user):
        return PersonStatus.ACTIVE if user.is_active else PersonStatus.BLOCKED


class BackofficeCognitoStateSerializer(serializers.Serializer):
    enabled = serializers.BooleanField()
    status = serializers.CharField(help_text="UserStatus de Cognito (CONFIRMED, FORCE_CHANGE_PASSWORD...)")
    mfa = serializers.ListField(child=serializers.CharField(), help_text="UserMFASettingList de Cognito")


class BackofficePersonDetailSerializer(BackofficePersonSerializer):
    cognito = serializers.SerializerMethodField()

    class Meta(BackofficePersonSerializer.Meta):
        fields = [*BackofficePersonSerializer.Meta.fields, "cognito"]

    @extend_schema_field(BackofficeCognitoStateSerializer(allow_null=True))
    def get_cognito(self, user):
        try:
            found = cognito_admin.call("admin_get_user", user)
        except APIException:
            return None  # sin Cognito, el resto de la ficha sigue sirviendo
        return {"enabled": found["Enabled"], "status": found["UserStatus"], "mfa": found.get("UserMFASettingList", [])}


class BackofficeBlockSerializer(BackofficeReasonSerializer):
    email = serializers.CharField(help_text="El correo de la persona, escrito para confirmar")


def people():
    memberships = Membership.objects.select_related("organization").prefetch_related(
        Prefetch("warehouse_access", WarehouseAccess.objects.select_related("warehouse"))
    ).order_by("organization__name")
    return (User.objects.filter(memberships__isnull=False).distinct()
            .annotate(last_access_at=Max("memberships__last_access_at"))
            .prefetch_related(Prefetch("memberships", memberships)).order_by("username"))


class PersonViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, BackofficeViewSet):
    """Las personas de los clientes (quien tiene alguna membresía)."""

    def get_queryset(self):
        qs = people()
        q = text_param(self.request, "q")
        if q and self.action == "list":
            qs = qs.filter(Q(username__icontains=q) | Q(email__icontains=q) | Q(first_name__icontains=q)
                           | Q(last_name__icontains=q))
        return qs

    def get_serializer_class(self):
        return BackofficePersonDetailSerializer if self.action == "retrieve" else BackofficePersonSerializer

    @extend_schema(parameters=[OpenApiParameter("q", description="nombre, usuario o correo")])
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    def act(self, request, action_name, operations, *, blocked=None, serializer_class=BackofficeReasonSerializer, change=None):
        """Una acción de acceso: valida, cambia, llama a Cognito y audita por cada organización.

        Cognito va antes de la auditoría: AuditLog.append bloquea la cabeza de la cadena hasta el
        commit y no debe quedar bloqueada mientras se espera a Cognito.
        """
        with transaction.atomic():
            # FOR NO KEY UPDATE: serializa dos acciones del staff sobre la persona sin frenar los
            # INSERT que la referencian (su propia auditoría en la app pide FOR KEY SHARE al validar
            # la FK y, con FOR UPDATE, esperaría con la cadena de auditoría bloqueada: deadlock).
            person = User.objects.select_for_update(no_key=True).get(pk=self.get_object().pk)
            if staff_roles(person):
                # Las cuentas del staff se gestionan con grant_staff, no desde el soporte a clientes.
                raise Conflict("Esta persona es del equipo de Estiba: su acceso no se gestiona aquí.")
            if blocked is not None and (not person.is_active) != blocked:
                raise Conflict("La persona ya está bloqueada." if not person.is_active else "La persona no está bloqueada.")
            serializer = serializer_class(data=request.data, context={"person": person})
            serializer.is_valid(raise_exception=True)
            if change:
                change(person, serializer.validated_data)
            for operation, params in operations:
                cognito_admin.call(operation, person, **params)
            # Una entrada por organización, con una sola vuelta por la cabeza de la auditoría: la persona decide
            # de cuántas es miembro.
            AuditLog.append_many([
                {"action": action_name, "target_ref": str(person.uuid), "actor_id": request.user.pk,
                 "organization_id": organization, "reason": serializer.validated_data["reason"]}
                for organization in person.memberships.values_list("organization_id", flat=True)
            ])
        return Response(BackofficePersonSerializer(people().get(pk=person.pk)).data)

    @extend_schema(request=BackofficeReasonSerializer, responses=BackofficePersonSerializer)
    @action(detail=True, methods=["post"], url_path="reset-mfa", permission_classes=[SUPPORT])
    def reset_mfa(self, request, uuid=None):
        def require_mfa(person, data):
            # Como el frontend: restablecer solo tiene sentido si la tiene activa.
            if not cognito_admin.call("admin_get_user", person).get("UserMFASettingList"):
                raise Conflict("No tiene la verificación en dos pasos activa.")

        off = {"Enabled": False, "PreferredMfa": False}
        return self.act(request, "security.mfa_reset", [
            # Primero cerrar las sesiones (idempotente e inocuo): si después falla quitar el MFA,
            # no queda la cuenta sin MFA y sin auditoría, solo sin sesiones.
            ("admin_user_global_sign_out", {}),
            ("admin_set_user_mfa_preference", {"SoftwareTokenMfaSettings": off, "SMSMfaSettings": off}),
        ], blocked=False, change=require_mfa)

    @extend_schema(request=BackofficeReasonSerializer, responses=BackofficePersonSerializer)
    @action(detail=True, methods=["post"], url_path="close-sessions", permission_classes=[SUPPORT])
    def close_sessions(self, request, uuid=None):
        # Invalida los refresh tokens; los access tokens valen hasta su exp (la API no consulta Cognito).
        return self.act(request, "security.sessions_closed", [("admin_user_global_sign_out", {})])

    @extend_schema(request=BackofficeReasonSerializer, responses=BackofficePersonSerializer)
    @action(detail=True, methods=["post"], url_path="password-reset", permission_classes=[SUPPORT])
    def password_reset(self, request, uuid=None):
        # Cognito envía el código para elegir contraseña nueva.
        return self.act(request, "security.password_reset", [("admin_reset_user_password", {})], blocked=False)

    @extend_schema(request=BackofficeBlockSerializer, responses=BackofficePersonSerializer)
    @action(detail=True, methods=["post"], permission_classes=[SUPPORT])
    def block(self, request, uuid=None):
        def check_and_block(person, data):
            if data["email"].strip().lower() != (person.email or person.username).lower():
                raise serializers.ValidationError({"email": ["Escribe el correo de la persona tal como se muestra."]})
            person.is_active = False  # authentication.py rechaza ya su token: el bloqueo es inmediato
            person.save(update_fields=["is_active"])

        return self.act(request, "security.blocked", [("admin_disable_user", {})], blocked=False,
                        serializer_class=BackofficeBlockSerializer, change=check_and_block)

    @extend_schema(request=BackofficeReasonSerializer, responses=BackofficePersonSerializer)
    @action(detail=True, methods=["post"], permission_classes=[SUPPORT])
    def unblock(self, request, uuid=None):
        def unblock(person, data):
            person.is_active = True
            person.save(update_fields=["is_active"])

        return self.act(request, "security.unblocked", [("admin_enable_user", {})], blocked=True, change=unblock)


class BackofficeInvitationSerializer(serializers.ModelSerializer):
    organization = serializers.UUIDField(source="organization.uuid")
    organization_name = serializers.CharField(source="organization.name")

    class Meta:
        model = Invitation
        fields = ["uuid", "organization", "organization_name", "email", "role", "status", "expires_at", "created_at"]


class InvitationViewSet(mixins.ListModelMixin, BackofficeViewSet):
    """Invitaciones pendientes: la «invitación pendiente» del directorio de personas."""

    serializer_class = BackofficeInvitationSerializer

    def get_queryset(self):
        qs = Invitation.objects.filter(status=InvitationStatus.PENDING).select_related("organization")
        q = text_param(self.request, "q")
        return (qs.filter(email__icontains=q) if q else qs).order_by("email", "organization__name", "pk")

    @extend_schema(parameters=[OpenApiParameter("q", description="correo")])
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    @extend_schema(request=BackofficeReasonSerializer, responses=BackofficeInvitationSerializer)
    @action(detail=True, methods=["post"], permission_classes=[SUPPORT])
    def resend(self, request, uuid=None):
        data = BackofficeReasonSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        # El servicio de #59 alarga la caducidad, reenvía el correo y lo audita (con el motivo).
        invitation = AccessSvc().resend_invitation(self.get_object(), request.user, reason=data.validated_data["reason"])
        return Response(BackofficeInvitationSerializer(invitation).data)


class BackofficeLegalChangeRequestSerializer(serializers.ModelSerializer):
    organization = serializers.UUIDField(source="organization.uuid")
    organization_name = serializers.CharField(source="organization.name")
    requested_by = serializers.UUIDField(source="requested_by.uuid")
    decided_by = serializers.UUIDField(source="decided_by.uuid", allow_null=True, default=None)

    class Meta:
        model = LegalChangeRequest
        fields = ["uuid", "organization", "organization_name", "kind", "reason", "proposed", "status",
                  "requested_by", "created_at", "decided_by", "decided_at", "decision_reason"]
        read_only_fields = ["proposed"]


class LegalChangeRequestViewSet(mixins.ListModelMixin, BackofficeViewSet):
    """Cambios de datos legales que pide la app. El staff los resuelve y, si los aprueba, edita los
    datos en billing-details de la organización."""

    serializer_class = BackofficeLegalChangeRequestSerializer

    def get_queryset(self):
        qs = LegalChangeRequest.objects.select_related("organization", "requested_by", "decided_by")
        status = self.request.query_params.get("status") if self.action == "list" else None
        return (qs.filter(status=status) if status else qs).order_by("-created_at", "-pk")

    @extend_schema(parameters=[OpenApiParameter("status", enum=LegalChangeStatus.values)])
    def list(self, request, *args, **kwargs):
        return super().list(request, *args, **kwargs)

    def decide(self, request, status):
        data = BackofficeReasonSerializer(data=request.data)
        data.is_valid(raise_exception=True)
        with transaction.atomic():
            change = LegalChangeRequest.objects.select_for_update().get(pk=self.get_object().pk)
            if change.status != LegalChangeStatus.PENDING:
                raise Conflict("La solicitud ya está resuelta.")
            change.status, change.decided_by, change.decided_at = status, request.user, timezone.now()
            change.decision_reason = data.validated_data["reason"]
            change.save()
            record(request, f"account.legal_change_{status.lower()}", str(change.uuid), change.organization_id,
                   change.decision_reason)
        return Response(BackofficeLegalChangeRequestSerializer(change).data)

    @extend_schema(request=BackofficeReasonSerializer, responses=BackofficeLegalChangeRequestSerializer)
    @action(detail=True, methods=["post"], permission_classes=[HasStaffRole("staff:billing")])
    def approve(self, request, uuid=None):
        return self.decide(request, LegalChangeStatus.APPROVED)

    @extend_schema(request=BackofficeReasonSerializer, responses=BackofficeLegalChangeRequestSerializer)
    @action(detail=True, methods=["post"], permission_classes=[HasStaffRole("staff:billing")])
    def reject(self, request, uuid=None):
        return self.decide(request, LegalChangeStatus.REJECTED)
