"""Organizaciones en el backoffice: cartera, alta, plan, facturación, gestor, suspensión y notas.

El staff ve todas las organizaciones: aquí no hay filtro por X-Organization (eso es la API de
la app). Cada cambio y su entrada de auditoría van en la misma transacción.
"""
import re
from datetime import timedelta

from django.core import serializers as django_serializers
from django.db import connection, transaction
from django.db.models import Case, Count, F, IntegerField, Max, OuterRef, Q, Subquery, Value, When
from django.db.models.functions import Coalesce
from django.http import HttpResponse
from django.utils import timezone
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_field
from rest_framework import mixins, serializers, status
from rest_framework.decorators import action
from rest_framework.generics import get_object_or_404
from rest_framework.response import Response

from accounts.models import User
from common.errors import Conflict
from common.permissions import STAFF_ROLES, HasStaffRole
from common.tenancy import SCOPES
from organizations.models import Membership, Organization, OrganizationSettings, OrgRole
from organizations.services import AccessSvc
from warehouses.models import Location, Warehouse

from . import plans
from .api import (
    ANY_STAFF, BackofficeReasonSerializer, BackofficeStaffUserSerializer, BackofficeViewSet, record, text_param, uuid_param,
)
from .models import OrganizationAccount, OrganizationNote, OrganizationStatus
from .signals import open_missing_accounts

# ASCII: sin él, \d admite dígitos de otros alfabetos («B١٢٣...») y se colaría un CIF repetido.
CIF = re.compile(r"^[A-Z][0-9]{7}[A-Z0-9]$", re.ASCII)
# Campos de orden de la lista (cerrado: un nombre libre sería un 500 al ordenar).
ORDERINGS = {"code", "name", "created_at", "last_access_at"}


def staff_users():
    return User.objects.filter(groups__name__in=STAFF_ROLES, is_active=True).distinct()


def _plan_limit(key: str):
    return Case(*(When(plan=code, then=Value(limits[key])) for code, limits in plans.PLANS.items()),
                output_field=IntegerField())


def _near(used: str, limit: str) -> Q:
    # Como isNearLimit del frontend: al 90 % o más de un límite mayor que 1.
    return Q(**{f"{limit}__gt": 1}) & Q(**{f"{used}__gte": F(limit) * 0.9})


def accounts():
    """Cuentas con el uso del plan anotado en SQL (sirve para filtrar y paginar)."""
    warehouses = (Warehouse.objects.filter(organization=OuterRef("organization"))
                  .values("organization").annotate(n=Count("pk")).values("n"))
    return (
        OrganizationAccount.objects
        .select_related("organization", "organization__settings", "account_manager", "transfer_to",
                        "transfer_requested_by")
        .annotate(
            used_warehouses=Coalesce(Subquery(warehouses), 0),
            used_people=Count("organization__memberships", distinct=True),
            last_access_at=Max("organization__memberships__last_access_at"),
            max_warehouses=_plan_limit("warehouses"),
            max_people=_plan_limit("people"),
        )
        .order_by("code")
    )


def warehouses_with_occupancy(qs):
    """Almacenes con ubicaciones y ubicaciones ocupadas (con stock), como el panel de la app."""
    def per_warehouse(locations):
        return Coalesce(Subquery(locations.filter(zone__warehouse=OuterRef("pk")).values("zone__warehouse")
                                 .annotate(n=Count("pk", distinct=True)).values("n")), 0)

    return qs.annotate(locations=per_warehouse(Location.objects.all()),
                       occupied_locations=per_warehouse(Location.objects.filter(stock_items__on_hand__gt=0)))


def occupancy_pct(warehouse) -> float:
    return round(warehouse.occupied_locations / warehouse.locations * 100, 1) if warehouse.locations else 0.0


class BackofficeSettingsSerializer(serializers.ModelSerializer):
    class Meta:
        model = OrganizationSettings
        fields = ["legal_name", "tax_id", "fiscal_address", "postal_code", "city", "province", "billing_email",
                  "privacy_email", "version"]


class BackofficeTransferSerializer(serializers.Serializer):
    to = BackofficeStaffUserSerializer(source="transfer_to")
    requested_by = BackofficeStaffUserSerializer(source="transfer_requested_by")
    reason = serializers.CharField(source="transfer_reason")
    requested_at = serializers.DateTimeField(source="transfer_requested_at")
    deadline = serializers.SerializerMethodField()

    def get_deadline(self, account) -> str:
        return (account.transfer_requested_at + timedelta(days=plans.OWNER_TRANSFER_DAYS)).isoformat()


class BackofficeUsageSerializer(serializers.Serializer):
    warehouses = serializers.IntegerField(source="used_warehouses")
    max_warehouses = serializers.IntegerField()
    people = serializers.IntegerField(source="used_people")
    max_people = serializers.IntegerField()


class BackofficeOrganizationSerializer(serializers.ModelSerializer):
    uuid = serializers.UUIDField(source="organization.uuid")
    name = serializers.CharField(source="organization.name")
    created_at = serializers.DateTimeField(source="organization.created_at")
    last_access_at = serializers.DateTimeField(allow_null=True)
    account_manager = BackofficeStaffUserSerializer(allow_null=True)
    usage = BackofficeUsageSerializer(source="*")
    settings = serializers.SerializerMethodField()
    transfer = serializers.SerializerMethodField()

    class Meta:
        model = OrganizationAccount
        fields = ["uuid", "code", "name", "plan", "status", "trial_ends_on", "account_manager", "payment_method",
                  "created_at", "last_access_at", "usage", "settings", "transfer"]

    @extend_schema_field(BackofficeSettingsSerializer(allow_null=True))
    def get_settings(self, account):
        found = getattr(account.organization, "settings", None)
        return BackofficeSettingsSerializer(found).data if found else None

    @extend_schema_field(BackofficeTransferSerializer(allow_null=True))
    def get_transfer(self, account):
        return BackofficeTransferSerializer(account).data if account.transfer_to_id else None


class BackofficeMemberSerializer(serializers.ModelSerializer):
    uuid = serializers.UUIDField(source="user.uuid")
    name = serializers.SerializerMethodField()
    email = serializers.EmailField(source="user.email")

    class Meta:
        model = Membership
        fields = ["uuid", "name", "email", "role", "job_title", "last_access_at"]

    def get_name(self, membership) -> str:
        return membership.user.get_full_name() or membership.user.username


class BackofficeWarehouseSummarySerializer(serializers.ModelSerializer):
    locations = serializers.IntegerField()
    occupied_locations = serializers.IntegerField()
    occupancy_pct = serializers.SerializerMethodField()

    class Meta:
        model = Warehouse
        fields = ["uuid", "code", "name", "city", "color_index", "locations", "occupied_locations", "occupancy_pct",
                  "occupancy_warning_pct"]

    def get_occupancy_pct(self, warehouse) -> float:
        return occupancy_pct(warehouse)


class BackofficeOrganizationDetailSerializer(BackofficeOrganizationSerializer):
    members = serializers.SerializerMethodField()
    warehouses = serializers.SerializerMethodField()

    class Meta(BackofficeOrganizationSerializer.Meta):
        fields = [*BackofficeOrganizationSerializer.Meta.fields, "members", "warehouses"]

    @extend_schema_field(BackofficeMemberSerializer(many=True))
    def get_members(self, account):
        members = account.organization.memberships.select_related("user").order_by("user__username")
        return BackofficeMemberSerializer(members, many=True).data

    @extend_schema_field(BackofficeWarehouseSummarySerializer(many=True))
    def get_warehouses(self, account):
        warehouses = warehouses_with_occupancy(Warehouse.objects.filter(organization=account.organization))
        return BackofficeWarehouseSummarySerializer(warehouses.order_by("code"), many=True).data


def _clean(value: str) -> str:
    return " ".join(value.split())


def _cif(value: str) -> str:
    cif = "".join(value.split()).upper()
    if not CIF.match(cif):
        raise serializers.ValidationError("Usa una letra, 7 dígitos y un dígito o letra de control.")
    return cif


class StaffUserField(serializers.SlugRelatedField):
    """Un gestor de cuenta por uuid: solo staff en activo."""

    def __init__(self, **kwargs):
        super().__init__(slug_field="uuid", queryset=User.objects.none(), **kwargs)

    def get_queryset(self):
        return staff_users()


class BackofficeOrganizationCreateSerializer(serializers.Serializer):
    name = serializers.CharField(max_length=120)
    cif = serializers.CharField(max_length=30)
    province = serializers.ChoiceField(plans.PROVINCES)
    plan = serializers.ChoiceField(plans.Plan.choices)
    start = serializers.ChoiceField([OrganizationStatus.TRIAL, OrganizationStatus.ACTIVE])
    account_manager = StaffUserField()
    # 254: el EmailField del modelo; uno más largo daría un DataError (500) al guardar.
    admin_email = serializers.EmailField(max_length=254)

    def validate_name(self, value):
        return _clean(value)

    def validate_cif(self, value):
        cif = _cif(value)
        # La unicidad no la impone la base de datos (el CIF es de OrganizationSettings, de la app).
        if OrganizationSettings.objects.filter(tax_id=cif).exists():
            raise serializers.ValidationError("Ya existe una organización con este CIF.")
        return cif

    def validate_admin_email(self, value):
        return value.strip().lower()


class BackofficePlanChangeSerializer(BackofficeReasonSerializer):
    plan = serializers.ChoiceField(plans.Plan.choices)

    def validate_plan(self, value):
        account = self.context["account"]
        if value == account.plan:
            raise serializers.ValidationError("Elige un plan distinto del actual.")
        limits = plans.PLANS[value]
        # Con el detalle: quien cambia el plan necesita saber qué sobra (antes lo tapaba el backoffice).
        over = [f"usa {used} {name} y este plan permite {limits[what]}"
                for what, name, used in (("warehouses", "almacenes", account.used_warehouses),
                                         ("people", "personas", account.used_people))
                if used > limits[what]]
        if over:
            raise serializers.ValidationError(f"El plan elegido no cubre el uso actual: la organización {'; '.join(over)}.")
        return value


class BackofficeBillingDetailsSerializer(serializers.Serializer):
    """Datos legales y de cobro. Los legales solo los cambia el staff: la app los pide con un
    LegalChangeRequest (#59)."""

    legal_name = serializers.CharField(max_length=160)
    tax_id = serializers.CharField(max_length=30)
    fiscal_address = serializers.CharField(max_length=200)
    postal_code = serializers.RegexField(r"^[0-9]{5}$", error_messages={"invalid": "Usa 5 dígitos."})
    city = serializers.CharField(max_length=80)
    province = serializers.ChoiceField(plans.PROVINCES)
    billing_email = serializers.EmailField(max_length=254)
    # Opcional: si no viene, se conserva el guardado.
    privacy_email = serializers.EmailField(max_length=254, required=False, allow_blank=True)
    payment_method = serializers.CharField(max_length=80)
    # Control de concurrencia de OrganizationSettings: la app también edita estos datos.
    version = serializers.IntegerField()

    def validate_tax_id(self, value):
        cif = _cif(value)
        # Como en el alta: el CIF no se repite entre organizaciones (la base de datos no lo impone).
        others = OrganizationSettings.objects.filter(tax_id=cif).exclude(organization_id=self.context["account"].pk)
        if others.exists():
            raise serializers.ValidationError("Ya existe una organización con este CIF.")
        return cif

    def validate(self, attrs):
        for name in ("legal_name", "fiscal_address", "city", "payment_method"):
            attrs[name] = _clean(attrs[name])
        for name in ("billing_email", "privacy_email"):
            if name in attrs:
                attrs[name] = attrs[name].strip().lower()
        return attrs


class BackofficeOwnerTransferSerializer(BackofficeReasonSerializer):
    account_manager = StaffUserField()
    # Opcional, como en el frontend («Motivo (opcional)»): si se da, queda en la auditoría.
    reason = serializers.CharField(max_length=2000, required=False, allow_blank=True, default="")

    def validate_account_manager(self, value):
        if value.pk == self.context["account"].account_manager_id:
            raise serializers.ValidationError("Elige un gestor distinto del actual.")
        return value


class BackofficeNoteSerializer(serializers.ModelSerializer):
    author = BackofficeStaffUserSerializer(read_only=True)

    class Meta:
        model = OrganizationNote
        fields = ["uuid", "author", "text", "created_at"]
        read_only_fields = ["uuid", "created_at"]

    def validate_text(self, value):
        if not value.strip():
            raise serializers.ValidationError("Este campo no puede estar en blanco.")
        return value.strip()


def _organization_filters():
    return [
        OpenApiParameter("status", enum=OrganizationStatus.values),
        OpenApiParameter("plan", enum=plans.Plan.values),
        OpenApiParameter("account_manager", description="uuid del gestor"),
        OpenApiParameter("province"),
        OpenApiParameter("near_limit", bool, description="al 90 % o más de algún límite del plan"),
        OpenApiParameter("q", description="nombre, CIF o código"),
        OpenApiParameter("ordering", enum=sorted({*ORDERINGS, *(f"-{o}" for o in ORDERINGS)}),
                         description="por defecto, -last_access_at (lo más reciente primero)"),
    ]


class OrganizationViewSet(mixins.ListModelMixin, mixins.RetrieveModelMixin, BackofficeViewSet):
    lookup_field = "organization__uuid"
    lookup_url_kwarg = "uuid"
    serializer_class = BackofficeOrganizationSerializer

    def get_queryset(self):
        qs = accounts()
        params = self.request.query_params
        if self.action != "list":
            return qs
        for name in ("status", "plan"):
            if params.get(name):
                qs = qs.filter(**{name: params[name]})
        if manager := uuid_param(self.request, "account_manager"):
            qs = qs.filter(account_manager__uuid=manager)
        if province := text_param(self.request, "province"):
            qs = qs.filter(organization__settings__province=province)
        if params.get("near_limit") in ("1", "true"):
            qs = qs.filter(_near("used_warehouses", "max_warehouses") | _near("used_people", "max_people"))
        if q := text_param(self.request, "q"):
            qs = qs.filter(Q(organization__name__icontains=q) | Q(code__icontains=q)
                           | Q(organization__settings__tax_id__icontains=q.replace(" ", "")))
        ordering = params.get("ordering", "-last_access_at")
        name = ordering.removeprefix("-")
        if name not in ORDERINGS:
            raise serializers.ValidationError({"ordering": [f"Usa uno de: {', '.join(sorted(ORDERINGS))}."]})
        field = {"name": "organization__name", "created_at": "organization__created_at"}.get(name, name)
        expression = F(field).desc(nulls_last=True) if ordering.startswith("-") else F(field).asc(nulls_last=True)
        # code al final: un orden único, para que la paginación no repita ni pierda filas.
        return qs.order_by(expression, "code")

    def get_serializer_class(self):
        return BackofficeOrganizationDetailSerializer if self.action != "list" else BackofficeOrganizationSerializer

    def detail_response(self, organization_pk, code=status.HTTP_200_OK):
        account = accounts().get(pk=organization_pk)
        return Response(BackofficeOrganizationDetailSerializer(account, context=self.get_serializer_context()).data,
                        status=code)

    def get_permissions(self):
        # El alta es de admin; el resto de escrituras declara su rol en su @action.
        return [HasStaffRole()()] if self.action == "create" else super().get_permissions()

    def locked_account(self):
        """La cuenta de la URL, bloqueada hasta el final de la transacción (dos cambios no se pisan).

        Se bloquea antes de leer el uso: Postgres no admite FOR UPDATE con agregados.
        Primero la Organization, como las altas que limita el plan en la app (almacenes,
        invitaciones): así una bajada de plan y un alta se esperan y no dejan el uso por encima
        del límite. FOR NO KEY UPDATE, igual que allí, para no chocar con el KEY SHARE que toma
        el insert de AuditLog; el mismo orden en los dos lados evita interbloqueos.
        """
        organization = get_object_or_404(Organization.objects.select_for_update(of=("self",), no_key=True),
                                         uuid=self.kwargs["uuid"])
        locked = get_object_or_404(OrganizationAccount.objects.select_for_update(of=("self",)), pk=organization.pk)
        return accounts().get(pk=locked.pk)

    @extend_schema(parameters=_organization_filters())
    def list(self, request, *args, **kwargs):
        open_missing_accounts()
        return super().list(request, *args, **kwargs)

    @extend_schema(request=BackofficeOrganizationCreateSerializer, responses={201: BackofficeOrganizationDetailSerializer})
    def create(self, request):
        data = self.validated(BackofficeOrganizationCreateSerializer, request.data)
        with transaction.atomic():
            organization = Organization.objects.create(name=data["name"])  # la señal abre la cuenta
            OrganizationSettings.objects.create(
                organization=organization, legal_name=data["name"], tax_id=data["cif"],
                province=data["province"], billing_email=data["admin_email"],
            )
            account = OrganizationAccount.objects.get(pk=organization.pk)
            account.plan, account.status, account.account_manager = data["plan"], data["start"], data["account_manager"]
            if data["start"] != OrganizationStatus.TRIAL:
                account.trial_ends_on = None
            account.save()
            # Quien administra la organización entra por la invitación de la app (#59), que envía el correo.
            AccessSvc().create_invitation(organization, request.user, email=data["admin_email"],
                                          role=OrgRole.ADMINISTRATOR)
            record(request, "account.organization_created", account.code, organization)
        return self.detail_response(organization.pk, status.HTTP_201_CREATED)

    def validated(self, serializer_class, data, **context):
        serializer = serializer_class(data=data, context={**self.get_serializer_context(), **context})
        serializer.is_valid(raise_exception=True)
        return serializer.validated_data

    @extend_schema(request=BackofficePlanChangeSerializer, responses=BackofficeOrganizationDetailSerializer)
    @action(detail=True, methods=["post"], permission_classes=[HasStaffRole("staff:billing")])
    @transaction.atomic
    def plan(self, request, uuid=None):
        account = self.locked_account()
        data = self.validated(BackofficePlanChangeSerializer, request.data, account=account)
        previous, account.plan = account.plan, data["plan"]
        account.save(update_fields=["plan"])
        record(request, "plan.changed", f"{previous}>{account.plan}", account.organization, data["reason"])
        return self.detail_response(account.pk)

    @extend_schema(request=BackofficeBillingDetailsSerializer, responses=BackofficeOrganizationDetailSerializer)
    @action(detail=True, methods=["put"], url_path="billing-details",
            permission_classes=[HasStaffRole("staff:billing")])
    @transaction.atomic
    def billing_details(self, request, uuid=None):
        account = self.locked_account()
        data = self.validated(BackofficeBillingDetailsSerializer, request.data, account=account)
        current = OrganizationSettings.objects.select_for_update().get_or_create(organization=account.organization)[0]
        if data.pop("version") != current.version:
            raise Conflict("Otra persona ha cambiado estos datos mientras tanto. Recárgalos y vuelve a intentarlo.")
        payment_method = data.pop("payment_method")
        changed = {name: value for name, value in data.items() if getattr(current, name) != value}
        if changed:
            for name, value in changed.items():
                setattr(current, name, value)
            current.version += 1
            current.save()
        if payment_method != account.payment_method:
            account.payment_method = payment_method
            account.save(update_fields=["payment_method"])
            changed["payment_method"] = payment_method
        if changed:
            record(request, "account.billing_details_updated", account.code, account.organization)
        return self.detail_response(account.pk)

    @extend_schema(methods=["post"], request=BackofficeOwnerTransferSerializer, responses=BackofficeOrganizationDetailSerializer)
    @extend_schema(methods=["delete"], request=None, responses=BackofficeOrganizationDetailSerializer)
    @action(detail=True, methods=["post", "delete"], url_path="owner-transfer",
            permission_classes=[HasStaffRole()])
    @transaction.atomic
    def owner_transfer(self, request, uuid=None):
        account = self.locked_account()
        if request.method == "DELETE":
            if not account.transfer_to_id:
                raise Conflict("No hay ningún traspaso pendiente.")
            account.transfer_to = account.transfer_requested_by = account.transfer_requested_at = None
            account.transfer_reason = ""
            action, reason = "account.owner_transfer_cancelled", ""
        else:
            if account.transfer_to_id:
                raise Conflict("Ya hay un traspaso pendiente.")
            data = self.validated(BackofficeOwnerTransferSerializer, request.data, account=account)
            account.transfer_to, account.transfer_reason = data["account_manager"], data["reason"]
            account.transfer_requested_by, account.transfer_requested_at = request.user, timezone.now()
            action, reason = "account.owner_transfer_requested", data["reason"]
        account.save()
        # target_ref es el código y no el correo del staff: la auditoría de la organización la ven sus miembros.
        record(request, action, account.code, account.organization, reason)
        return self.detail_response(account.pk)

    @extend_schema(request=BackofficeReasonSerializer, responses=BackofficeOrganizationDetailSerializer)
    @action(detail=True, methods=["post"], permission_classes=[HasStaffRole("staff:billing")])
    @transaction.atomic
    def suspend(self, request, uuid=None):
        account = self.locked_account()
        if account.status in (OrganizationStatus.SUSPENDED, OrganizationStatus.CLOSED):
            raise Conflict("La organización ya está suspendida." if account.status == OrganizationStatus.SUSPENDED else "La organización está cerrada.")
        data = self.validated(BackofficeReasonSerializer, request.data)
        account.status = OrganizationStatus.SUSPENDED
        account.save(update_fields=["status"])
        record(request, "account.suspended", account.code, account.organization, data["reason"])
        return self.detail_response(account.pk)

    @extend_schema(request=None, responses={(200, "application/json"): {
        "type": "array", "description": "Filas en el formato de serialización de Django (model, pk, fields).",
        "items": {"type": "object", "properties": {
            "model": {"type": "string"}, "pk": {}, "fields": {"type": "object"}}}}})
    @action(detail=True, methods=["post"], permission_classes=[HasStaffRole()])
    def export(self, request, uuid=None):
        """Descarga los datos de la organización en JSON (formato de serialización de Django).

        Va en la respuesta y no a un bucket: el de ficheros es de lectura pública y una URL
        firmada no protegería nada.
        """
        account = self.get_object()
        organization = account.organization
        # shortcut: síncrono; pasar a una tarea en segundo plano cuando una exportación tarde más de ~10 s.
        outermost = not connection.in_atomic_block
        with transaction.atomic():
            if outermost and connection.vendor == "postgresql":
                # Una sola instantánea para todas las tablas: sin ella, un cambio a mitad dejaría
                # filas que no casan (un movimiento sin su stock). Tiene que ser la primera sentencia
                # de la transacción (dentro de otra, como en los tests, ya no se puede).
                connection.cursor().execute("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ")
            rows = [organization]
            for model, scope in SCOPES.items():
                rows.extend(model.objects.filter(**{scope.org: organization}).order_by("pk"))
            body = django_serializers.serialize("json", rows)
        # Fuera de la instantánea: en REPEATABLE READ, bloquear la cabeza de la auditoría tras
        # otra escritura auditada daría 40001 (409). Si la auditoría falla, no hay descarga.
        with transaction.atomic():
            record(request, "account.export_requested", account.code, organization)
        response = HttpResponse(body, content_type="application/json")
        response["Content-Disposition"] = f'attachment; filename="{account.code}-{timezone.now():%Y%m%d}.json"'
        return response

    @extend_schema(methods=["get"], responses=BackofficeNoteSerializer(many=True))
    @extend_schema(methods=["post"], request=BackofficeNoteSerializer, responses={201: BackofficeNoteSerializer})
    @action(detail=True, methods=["get", "post"], permission_classes=[ANY_STAFF], pagination_class=None)
    def notes(self, request, uuid=None):
        account = self.get_object()
        if request.method == "GET":
            notes = account.organization.notes.select_related("author").order_by("created_at")
            return Response(BackofficeNoteSerializer(notes, many=True).data)
        serializer = BackofficeNoteSerializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        # Las notas son internas y no se auditan (el prototipo tampoco lo hace).
        serializer.save(organization=account.organization, author=request.user)
        return Response(serializer.data, status=status.HTTP_201_CREATED)
