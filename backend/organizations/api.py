"""Capa HTTP de identidad y acceso: sesión, organizaciones, miembros, invitaciones y ajustes."""
from collections import defaultdict
from uuid import UUID

from django.db import transaction
from django.utils import timezone
from drf_spectacular.types import OpenApiTypes
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import serializers, viewsets
from rest_framework.decorators import action
from rest_framework.exceptions import MethodNotAllowed, PermissionDenied
from rest_framework.generics import get_object_or_404
from rest_framework.parsers import MultiPartParser
from rest_framework.permissions import SAFE_METHODS, IsAuthenticated
from rest_framework.response import Response
from rest_framework.routers import SimpleRouter
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from accounts.models import User
from common.api import OrgAutoSchema, OrgViewSet, Pagination, UuidSerializer, UuidViewSet
from common.images import clear_image, replace_image
from common.permissions import OrganizationMember, require_role
from common.storage import signed_url
from common.throttling import FailOpenMixin
from staff.plans import PROVINCES
from warehouses.models import Warehouse

from .models import (
    ROLE_LEVEL, Invitation, InvitationStatus, LegalChangeKind, LegalChangeRequest, Membership, Organization, OrganizationSettings,
    OrgRole, WarehouseRole,
)
from .services import AccessSvc, audit
from .validators import nif_error, normalize_tax_id

ADMIN = OrgRole.ADMINISTRATOR

# Invitaciones pendientes que devuelve /api/me. Cada una firma el logo de su organización y
# cualquiera puede invitar a cualquier correo, así que sin tope un tercero haría que /api/me
# de timeout. /api/me trae las primeras y dice cuántas hay en total; el resto, página a página,
# en GET /api/my-invitations: el tope acota el coste, no esconde invitaciones.
ME_MAX_PENDING_INVITATIONS = 20


def pending_invitations(user):
    """Invitaciones vivas a mi correo, de la más antigua a la más reciente."""
    email = getattr(user, "email", "")
    if not email:
        return Invitation.objects.none()
    return Invitation.objects.filter(
        email__iexact=email, status=InvitationStatus.PENDING, expires_at__gt=timezone.now()
    ).select_related("organization").order_by("created_at", "pk")


def invitation_payload(invitation):
    return {
        "uuid": invitation.uuid, "organization": org_payload(invitation.organization), "role": invitation.role,
        "expires_at": invitation.expires_at, "created_at": invitation.created_at,
    }


def logo_url(org):
    return signed_url(org.logo.name) if org.logo else None


def org_payload(org):
    return {"uuid": org.uuid, "name": org.name, "logo_url": logo_url(org)}


def effective_role(org_role, warehouse_role="NONE"):
    """El rol del almacén nunca supera al de la organización; el administrador lo es en todos."""
    if org_role == ADMIN:
        return ADMIN
    return min(warehouse_role, org_role, key=ROLE_LEVEL.__getitem__)


def warehouse_roles(membership, warehouses):
    """Todos los almacenes de la organización con su rol efectivo, también los NONE (la UI los atenúa)."""
    granted = {a.warehouse_id: a.role for a in membership.warehouse_access.all()}
    return [
        {"uuid": w.uuid, "code": w.code, "name": w.name,
         "role": effective_role(membership.role, granted.get(w.pk, "NONE"))}
        for w in warehouses
    ]


def warehouses_by_org(org_ids):
    result = defaultdict(list)
    for w in Warehouse.objects.filter(organization_id__in=org_ids).order_by("code"):
        result[w.organization_id].append(w)
    return result


def membership_payloads(memberships):
    memberships = list(memberships.select_related("organization").prefetch_related("warehouse_access"))
    warehouses = warehouses_by_org({m.organization_id for m in memberships})
    return [
        {
            "uuid": m.uuid, "organization": org_payload(m.organization), "role": m.role, "job_title": m.job_title,
            "last_access_at": m.last_access_at, "warehouses": warehouse_roles(m, warehouses[m.organization_id]),
        }
        for m in memberships
    ]


def me_payload(user):
    memberships = Membership.objects.filter(user=user).order_by("created_at", "pk")
    payloads = membership_payloads(memberships)
    last = next((m["organization"]["uuid"] for m in payloads
                 if user.last_organization_id and m["organization"]["uuid"] == user.last_organization.uuid), None)
    invitations = pending_invitations(user)
    total = invitations.count()
    return {
        "uuid": user.uuid, "username": user.username, "email": user.email,
        "first_name": user.first_name, "last_name": user.last_name,
        "auto_enter_last_organization": user.auto_enter_last_organization,
        "last_organization": last,
        "memberships": payloads,
        "pending_invitations": [invitation_payload(i) for i in invitations[:ME_MAX_PENDING_INVITATIONS]],
        "pending_invitations_total": total,
        "pending_invitations_has_more": total > ME_MAX_PENDING_INVITATIONS,
    }


class RequireAdmin:
    """Exige ADMINISTRATOR al escribir (y al leer si `admin_reads`), antes de buscar ningún objeto."""

    admin_reads = False

    def check_permissions(self, request):
        super().check_permissions(request)
        if self.admin_reads or request.method not in SAFE_METHODS:
            require_role(request, ADMIN)


# --- Sesión ---

class OwnOrganizationField(serializers.SlugRelatedField):
    """Solo ofrece las organizaciones de la persona: un uuid ajeno es "no existe", igual que uno inventado."""

    def get_queryset(self):
        return Organization.objects.filter(memberships__user=self.context["request"].user)


class MeSerializer(serializers.ModelSerializer):
    last_organization = OwnOrganizationField(
        slug_field="uuid", allow_null=True, required=False, queryset=Organization.objects.none()
    )

    class Meta:
        model = User
        fields = ["first_name", "last_name", "auto_enter_last_organization", "last_organization"]

    def validate_last_organization(self, org):
        if org and not Membership.objects.filter(user=self.instance, organization=org).exists():
            raise serializers.ValidationError("No eres miembro de esa organización.")
        return org


class OrganizationBriefSerializer(serializers.Serializer):
    uuid = serializers.UUIDField()
    name = serializers.CharField()
    logo_url = serializers.CharField(allow_null=True)


class MeWarehouseSerializer(serializers.Serializer):
    uuid = serializers.UUIDField()
    code = serializers.CharField()
    name = serializers.CharField()
    # Rol efectivo: NONE, un rol de almacén o ADMINISTRATOR (lo es en todos); por eso no es un enum.
    role = serializers.CharField()


class MeMembershipSerializer(serializers.Serializer):
    uuid = serializers.UUIDField()
    organization = OrganizationBriefSerializer()
    role = serializers.ChoiceField(choices=OrgRole.choices)
    job_title = serializers.CharField()
    last_access_at = serializers.DateTimeField(allow_null=True)
    warehouses = MeWarehouseSerializer(many=True)


class MePendingInvitationSerializer(serializers.Serializer):
    uuid = serializers.UUIDField()
    organization = OrganizationBriefSerializer()
    role = serializers.ChoiceField(choices=OrgRole.choices)
    expires_at = serializers.DateTimeField()
    created_at = serializers.DateTimeField()


class MeResponseSerializer(serializers.Serializer):
    """Lo que devuelven GET y PATCH de /api/me (me_payload)."""

    uuid = serializers.UUIDField()
    username = serializers.CharField()
    email = serializers.CharField()
    first_name = serializers.CharField()
    last_name = serializers.CharField()
    auto_enter_last_organization = serializers.BooleanField()
    last_organization = serializers.UUIDField(allow_null=True)
    memberships = MeMembershipSerializer(many=True)
    # Las primeras (hasta ME_MAX_PENDING_INVITATIONS); si has_more, el resto está en /api/my-invitations.
    pending_invitations = MePendingInvitationSerializer(many=True)
    pending_invitations_total = serializers.IntegerField()
    pending_invitations_has_more = serializers.BooleanField()


class MeView(APIView):
    permission_classes = [IsAuthenticated]
    serializer_class = MeSerializer

    @extend_schema(responses=MeResponseSerializer)
    def get(self, request):
        return Response(me_payload(request.user))

    @extend_schema(request=MeSerializer, responses=MeResponseSerializer)
    def patch(self, request):
        serializer = MeSerializer(request.user, data=request.data, partial=True, context={"request": request})
        serializer.is_valid(raise_exception=True)
        serializer.save()
        return Response(me_payload(request.user))


# --- Organizaciones ---

class OrganizationSerializer(serializers.ModelSerializer):
    logo_url = serializers.SerializerMethodField()

    class Meta:
        model = Organization
        fields = ["uuid", "name", "logo_url"]

    def get_logo_url(self, org) -> str | None:
        return logo_url(org)


# update y destroy contestan siempre 405: no se publican en el esquema (el PATCH sí).
@extend_schema_view(update=extend_schema(exclude=True), destroy=extend_schema(exclude=True))
class OrganizationViewSet(UuidViewSet):
    http_method_names = ["get", "post", "patch", "put", "delete", "head", "options"]
    permission_classes = [IsAuthenticated]
    serializer_class = OrganizationSerializer
    queryset = Organization.objects.order_by("name")

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):
            return Organization.objects.none()
        return super().get_queryset().filter(memberships__user=self.request.user)

    def perform_create(self, serializer):
        serializer.instance = AccessSvc().create_organization(self.request.user, serializer.validated_data["name"])

    def perform_update(self, serializer):
        org = serializer.instance
        if not Membership.objects.filter(user=self.request.user, organization=org, role=ADMIN).exists():
            raise PermissionDenied()
        with transaction.atomic():
            serializer.save()
            audit("organization.update", org, self.request.user, org)

    @action(detail=True, methods=["post"])
    def enter(self, request, uuid=None):
        org = self.get_object()
        with transaction.atomic():
            Membership.objects.filter(user=request.user, organization=org).update(last_access_at=timezone.now())
            request.user.last_organization = org
            request.user.save(update_fields=["last_organization"])
            audit("organization.enter", org, request.user, org)
        return Response(status=204)


    def update(self, request, *args, **kwargs):
        # El PUT y el DELETE de la organización no existen: solo los del logo.
        if not kwargs.get("partial"):
            raise MethodNotAllowed(request.method)
        return super().update(request, *args, **kwargs)

    def destroy(self, request, *args, **kwargs):
        raise MethodNotAllowed(request.method)

    def _admin_org(self):
        """La organización de la URL, solo si soy su ADMINISTRATOR (no miembro: 404, otro rol: 403)."""
        org = self.get_object()
        if not Membership.objects.filter(user=self.request.user, organization=org, role=ADMIN).exists():
            raise PermissionDenied()
        return org

    @extend_schema(
        request={"multipart/form-data": {
            "type": "object", "properties": {"file": {"type": "string", "format": "binary"}}, "required": ["file"],
        }},
        responses=OrganizationSerializer,
    )
    @action(detail=True, methods=["put"], url_path="logo", parser_classes=[MultiPartParser])
    def put_logo(self, request, uuid=None):
        org = self._admin_org()  # antes de guardar nada: un 403 no deja ficheros
        with transaction.atomic():
            replace_image(org, "logo", request.FILES.get("file"), "logos")
            audit("organization.logo.update", org, request.user, org)
        return Response(self.get_serializer(org).data)

    @put_logo.mapping.delete
    @extend_schema(responses={204: None})
    def delete_logo(self, request, uuid=None):
        org = self._admin_org()
        with transaction.atomic():
            if clear_image(org, "logo"):
                audit("organization.logo.delete", org, request.user, org)
        return Response(status=204)


# --- Miembros ---

class MemberSerializer(serializers.ModelSerializer):
    user = serializers.SerializerMethodField()
    warehouses = serializers.SerializerMethodField()

    class Meta:
        model = Membership
        fields = ["uuid", "user", "role", "job_title", "last_access_at", "warehouses"]
        read_only_fields = ["last_access_at"]

    def get_user(self, membership) -> dict:
        u = membership.user
        return {"uuid": u.uuid, "username": u.username, "email": u.email,
                "first_name": u.first_name, "last_name": u.last_name}

    def get_warehouses(self, membership) -> list:
        return warehouse_roles(membership, self.context["warehouses"])


class WarehouseRoleSerializer(serializers.Serializer):
    role = serializers.ChoiceField(choices=WarehouseRole.choices)


@extend_schema_view(update=extend_schema(exclude=True))
class MemberViewSet(RequireAdmin, OrgViewSet):
    write_role = ADMIN
    http_method_names = ["get", "patch", "delete", "put", "head", "options"]
    queryset = Membership.objects.select_related("user").prefetch_related("warehouse_access").order_by("created_at", "pk")
    serializer_class = MemberSerializer

    def get_serializer_context(self):
        context = super().get_serializer_context()
        if not getattr(self, "swagger_fake_view", False):
            context["warehouses"] = list(
                Warehouse.objects.filter(organization=self.request.access.organization).order_by("code")
            )
        return context

    def update(self, request, *args, **kwargs):
        # El PUT es solo de la ruta de almacenes; el miembro se edita con PATCH.
        if not kwargs.get("partial"):
            raise MethodNotAllowed(request.method)
        return super().update(request, *args, **kwargs)

    def perform_update(self, serializer):
        serializer.instance = AccessSvc().update_member(serializer.instance, self.request.user, **serializer.validated_data)

    def perform_destroy(self, instance):
        AccessSvc().remove_member(instance, self.request.user)

    @extend_schema(parameters=[OpenApiParameter("warehouse_uuid", OpenApiTypes.UUID, OpenApiParameter.PATH)])
    @action(detail=True, methods=["put"], url_path=r"warehouses/(?P<warehouse_uuid>[^/.]+)",
            serializer_class=WarehouseRoleSerializer)
    def set_warehouse(self, request, uuid=None, warehouse_uuid=None):
        membership = self.get_object()
        warehouse = get_object_or_404(Warehouse, organization=request.access.organization, uuid=warehouse_uuid)
        body = WarehouseRoleSerializer(data=request.data)
        body.is_valid(raise_exception=True)
        AccessSvc().set_warehouse_role(membership, warehouse, body.validated_data["role"], request.user)
        return Response({"warehouse": warehouse.uuid, "role": body.validated_data["role"]})


# --- Invitaciones ---

class InvitationSerializer(serializers.ModelSerializer):
    grants = serializers.JSONField(required=False, default=list)

    class Meta:
        model = Invitation
        fields = ["uuid", "email", "role", "grants", "status", "expires_at", "created_at"]
        read_only_fields = ["status", "expires_at", "created_at"]

    def validate_email(self, email):
        return email.strip()

    def validate_grants(self, grants):
        """Forma de cada grant; el tope por rol lo comprueba AccessSvc."""
        if not isinstance(grants, list):
            raise serializers.ValidationError("Se esperaba una lista.")
        org = self.context["request"].access.organization
        known = {str(u) for u in Warehouse.objects.filter(organization=org).values_list("uuid", flat=True)}
        errors, clean, seen = [], [], set()
        for grant in grants:
            error = {}
            if not isinstance(grant, dict):
                error["non_field_errors"] = ["Se esperaba un objeto."]
            else:
                try:
                    warehouse = str(UUID(str(grant.get("warehouse"))))
                except ValueError:
                    warehouse = None
                if warehouse not in known or warehouse in seen:
                    error["warehouse"] = ["Almacén desconocido o repetido."]
                if grant.get("role") not in WarehouseRole.values:
                    error["role"] = ["Rol no válido."]
                seen.add(warehouse)
                clean.append({"warehouse": warehouse, "role": grant.get("role")})
            errors.append(error)
        if any(errors):
            raise serializers.ValidationError(errors)
        return clean


class InvitationCreateThrottle(FailOpenMixin, UserRateThrottle):
    """10 invitaciones nuevas por minuto y usuario. La tasa va aquí y no en settings.py: solo la usa esta vista.

    El contador vive en la caché por defecto (Redis en producción), así que vale igual con varias tareas.
    """

    scope = "invitation_create"
    rate = "10/min"


class InvitationViewSet(RequireAdmin, OrgViewSet):
    write_role = ADMIN
    admin_reads = True
    http_method_names = ["get", "post", "head", "options"]
    queryset = Invitation.objects.order_by("-created_at", "-pk")
    serializer_class = InvitationSerializer

    def get_throttles(self):
        # Solo al crear: listar, revocar y reenviar no inundan a nadie con invitaciones nuevas.
        # Se suma al límite general de escrituras, no lo sustituye.
        if self.action == "create":
            return [*super().get_throttles(), InvitationCreateThrottle()]
        return super().get_throttles()

    def perform_create(self, serializer):
        serializer.instance = AccessSvc().create_invitation(
            self.request.access.organization, self.request.user, **serializer.validated_data
        )

    @action(detail=True, methods=["post"])
    def revoke(self, request, uuid=None):
        invitation = AccessSvc().revoke_invitation(self.get_object(), request.user)
        return Response(self.get_serializer(invitation).data)

    @action(detail=True, methods=["post"])
    def resend(self, request, uuid=None):
        invitation = AccessSvc().resend_invitation(self.get_object(), request.user)
        return Response(self.get_serializer(invitation).data)


class MyInvitationPagination(Pagination):
    # Cada invitación firma un logo: páginas pequeñas.
    default_limit = 20
    max_limit = 50


class MyInvitationViewSet(viewsets.GenericViewSet):
    """Las invitaciones de mi correo verificado: no llevan cabecera porque aún no soy de la organización."""

    permission_classes = [IsAuthenticated]
    lookup_field = "uuid"
    serializer_class = InvitationSerializer
    queryset = Invitation.objects.all()
    pagination_class = MyInvitationPagination

    def get_queryset(self):
        email = getattr(self.request.user, "email", "")
        if getattr(self, "swagger_fake_view", False) or not email:
            return Invitation.objects.none()
        return super().get_queryset().filter(email__iexact=email)

    @extend_schema(responses=MePendingInvitationSerializer(many=True))
    def list(self, request):
        """Todas mis invitaciones vivas, paginadas: lo que /api/me no cabe en su tope."""
        page = self.paginate_queryset(pending_invitations(request.user))
        return self.get_paginated_response([invitation_payload(i) for i in page])

    @action(detail=True, methods=["post"])
    def accept(self, request, uuid=None):
        membership = AccessSvc().accept_invitation(self.get_object(), request.user)
        return Response(membership_payloads(Membership.objects.filter(pk=membership.pk))[0])

    @action(detail=True, methods=["post"])
    def reject(self, request, uuid=None):
        AccessSvc().reject_invitation(self.get_object(), request.user)
        return Response(status=204)


# --- Ajustes y cambios legales ---

class SettingsSerializer(serializers.ModelSerializer):
    # Control de versión: sin él (o con otro) no se guarda.
    version = serializers.IntegerField(min_value=1)

    class Meta:
        model = OrganizationSettings
        exclude = ["id", "organization"]
        # La identidad legal cambia con una LegalChangeRequest que resuelve el staff (#58).
        read_only_fields = ["legal_name", "tax_id", "country_code"]

    def validate_province(self, value):
        if value and value not in PROVINCES:
            raise serializers.ValidationError("Provincia desconocida.")
        return value


class OrganizationSettingsView(RequireAdmin, APIView):
    permission_classes = [IsAuthenticated, OrganizationMember]
    schema = OrgAutoSchema()
    serializer_class = SettingsSerializer

    def get(self, request):
        row, _ = OrganizationSettings.objects.get_or_create(organization=request.access.organization)
        return Response(SettingsSerializer(row).data)

    def put(self, request):
        serializer = SettingsSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        row = AccessSvc().update_settings(request.access.organization, request.user, serializer.validated_data)
        return Response(SettingsSerializer(row).data)


class LegalChangeRequestSerializer(UuidSerializer):
    class Meta:
        model = LegalChangeRequest
        fields = [
            "uuid", "kind", "reason", "proposed", "status", "created_at", "decided_by", "decided_at", "decision_reason",
        ]
        read_only_fields = ["status", "created_at", "decided_by", "decided_at", "decision_reason"]

    def validate(self, attrs):
        proposed = attrs.get("proposed", {})
        if attrs["kind"] == LegalChangeKind.PRIVACY:
            if proposed:
                raise serializers.ValidationError({"proposed": "Una solicitud de privacidad no lleva datos propuestos."})
        else:
            attrs["proposed"] = self._identity(proposed)
        return super().validate(attrs)

    @staticmethod
    def _identity(proposed) -> dict:
        errors = {}
        if not isinstance(proposed, dict) or set(proposed) != {"legal_name", "tax_id"}:
            raise serializers.ValidationError({"proposed": "Envía exactamente legal_name y tax_id."})
        legal_name, tax_id = proposed["legal_name"], proposed["tax_id"]
        if not isinstance(legal_name, str) or not legal_name.strip() or len(legal_name.strip()) > 160:
            errors["legal_name"] = "Indica una razón social de hasta 160 caracteres."
        if not isinstance(tax_id, str) or len(tax_id) > 30:
            errors["tax_id"] = "Indica un NIF de hasta 30 caracteres."
        elif error := nif_error(tax_id):
            errors["tax_id"] = error
        if errors:
            raise serializers.ValidationError({"proposed": errors})
        return {"legal_name": legal_name.strip(), "tax_id": normalize_tax_id(tax_id)}

    decided_by = serializers.SlugRelatedField(slug_field="uuid", read_only=True)


class LegalChangeRequestViewSet(RequireAdmin, OrgViewSet):
    write_role = ADMIN
    http_method_names = ["get", "post", "head", "options"]
    queryset = LegalChangeRequest.objects.select_related("decided_by").order_by("-created_at", "-pk")
    serializer_class = LegalChangeRequestSerializer

    def perform_create(self, serializer):
        with transaction.atomic():
            request = serializer.save(requested_by=self.request.user)
            audit("legal_change.request", request, self.request.user, request.organization)


router = SimpleRouter(trailing_slash=False)
router.register("organizations", OrganizationViewSet, basename="organization")
router.register("members", MemberViewSet, basename="member")
router.register("invitations", InvitationViewSet, basename="invitation")
router.register("my-invitations", MyInvitationViewSet, basename="my-invitation")
router.register("legal-change-requests", LegalChangeRequestViewSet, basename="legal-change-request")
