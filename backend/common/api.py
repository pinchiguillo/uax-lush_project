"""Piezas comunes de la capa web.

Los recursos se identifican por su uuid y el id numérico no sale de la base de datos.
Las usan los api.py de cada módulo.
"""
from copy import copy

from django.core.exceptions import NON_FIELD_ERRORS
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError, OperationalError, transaction
from django.db.models import CheckConstraint, F, ProtectedError, Q, RestrictedError, UniqueConstraint
from drf_spectacular.openapi import AutoSchema
from drf_spectacular.utils import OpenApiParameter
from rest_framework import serializers, status, viewsets
from rest_framework.exceptions import MethodNotAllowed
from rest_framework.permissions import SAFE_METHODS, IsAuthenticated
from rest_framework.pagination import LimitOffsetPagination
from rest_framework.response import Response
from rest_framework.settings import api_settings
from rest_framework.views import exception_handler as drf_exception_handler

from .errors import DomainError, status_label
from .permissions import OrganizationMember, require_role
from .tenancy import scope_of, scoped


class Pagination(LimitOffsetPagination):
    # Sin tope, un solo GET de los movimientos o de la auditoría devolvería todas las filas.
    default_limit = 50
    max_limit = 200


class RecentMixin:
    """`?since=<fecha ISO>` en el listado: los abiertos siempre, y los cerrados desde esa fecha.

    Así la app no se descarga el histórico entero. `recent_fields` son las fechas que deciden si un
    cerrado es reciente (basta una: la de alta o la de cierre); `open_q`, qué filas siguen abiertas
    (None: todas son histórico).
    """

    recent_fields: tuple[str, ...]
    open_q: Q | None = None

    def get_queryset(self):
        qs = super().get_queryset()
        raw = self.request.query_params.get("since") if getattr(self, "action", None) == "list" else None
        if raw is None:
            return qs
        try:
            since = serializers.DateTimeField().run_validation(raw)
        except serializers.ValidationError as error:
            raise serializers.ValidationError({"since": error.detail}) from error
        keep = Q()
        for field in self.recent_fields:
            keep |= Q(**{f"{field}__gte": since})
        if self.open_q is not None:
            keep |= self.open_q
        return qs.filter(keep)


class UuidRelatedField(serializers.SlugRelatedField):
    """Relación que entra y sale por uuid."""

    def __init__(self, **kwargs):
        super().__init__(slug_field="uuid", **kwargs)

    def get_queryset(self):
        qs = super().get_queryset()
        # Sin esto se podría enlazar un objeto de otra organización conociendo su uuid.
        # Sin cabecera (sin `access`) no hay organización de referencia: cierra y no ofrece nada.
        access = getattr(self.context.get("request"), "access", None)
        return scoped(qs, access) if access else qs.none()


# Las acciones estándar de escritura del viewset; las demás (@action) piden su propio rol.
WRITE_ACTIONS = ("create", "update", "partial_update")


class UuidSerializer(serializers.ModelSerializer):
    """Serializer base: las relaciones van por uuid y el modelo comprueba sus restricciones antes de guardar."""

    serializer_related_field = UuidRelatedField
    # Campos que acotan una restricción UNIQUE y no cuentan para decidir en qué campo se informa (p. ej. el almacén).
    scope_fields: tuple[str, ...] = ()

    def validate(self, attrs):
        attrs = super().validate(attrs)
        # La organización de un alta es la de la cabecera, nunca la que mande el cliente.
        access = getattr(self.context.get("request"), "access", None)
        if self.instance is None and any(f.name == "organization" for f in self.Meta.model._meta.fields):
            attrs["organization"] = access.organization
        # Se prueban las restricciones del modelo (CHECK y UNIQUE) sobre el dato tal como quedaría.
        # Así un SKU repetido o una cantidad negativa son un 400 con su motivo y no un error al guardar.
        candidate = copy(self.instance) if self.instance is not None else self.Meta.model()
        for name, value in attrs.items():
            setattr(candidate, name, value)
        self._require_write_role(candidate)
        try:
            candidate.validate_constraints()
        except DjangoValidationError as error:
            errors = error.message_dict
            self._move_unique_errors_to_field(candidate, errors)
            # Django llama __all__ a los errores del objeto entero. DRF los llama non_field_errors.
            if NON_FIELD_ERRORS in errors:
                errors[api_settings.NON_FIELD_ERRORS_KEY] = errors.pop(NON_FIELD_ERRORS)
            raise serializers.ValidationError(errors) from error
        return attrs

    def _require_write_role(self, candidate):
        """El rol de escritura va antes que los UNIQUE: un 400 «ya existe» revelaría códigos de almacenes ocultos.

        Es la misma comprobación que hacen perform_create y perform_update tras guardar, adelantada.
        Solo en el serializer de la petición (los anidados, las líneas, no tienen almacén propio) y solo al
        crear o editar: las acciones de cada recurso piden su propio rol.
        """
        view, request = self.context.get("view"), self.context.get("request")
        role = getattr(view, "write_role", None)
        if self.parent is not None or role is None or getattr(view, "action", None) not in WRITE_ACTIONS:
            return
        creating = self.instance is None
        require_role(request, role, view._warehouse_of(candidate, creating))
        if not creating:
            require_role(request, role, view._origin_warehouse)

    def update(self, instance, validated_data):
        # Solo se escriben los campos cambiados: guardar la fila entera pisaría lo que otra petición
        # (bloqueo de ubicación, imagen, plano) haya escrito en otras columnas desde que se leyó.
        if not validated_data:
            return instance
        for name, value in validated_data.items():
            setattr(instance, name, value)
        instance.save(update_fields=list(validated_data))
        return instance

    def _move_unique_errors_to_field(self, candidate, errors):
        """Una restricción que, sin la organización, afecta a un solo campo se informa en ese campo.

        Django solo lo hace con los UNIQUE de un único campo; los de (organización, campo), los
        de expresión (Upper) y los CHECK salen como errores del objeto entero.
        """
        for constraint in candidate._meta.constraints:
            if NON_FIELD_ERRORS not in errors:
                continue
            if isinstance(constraint, UniqueConstraint):
                names = set(constraint.fields) | {
                    e.name for expr in constraint.expressions for e in _field_refs(expr)
                }
            elif isinstance(constraint, CheckConstraint):
                names = _condition_fields(constraint.condition)
            else:
                continue
            names -= {"organization", *self.scope_fields}
            if len(names) != 1:
                continue
            try:
                constraint.validate(type(candidate), candidate)
            except DjangoValidationError as unique_error:
                message = unique_error.messages
                errors.setdefault(names.pop(), []).extend(message)
                errors[NON_FIELD_ERRORS] = [m for m in errors[NON_FIELD_ERRORS] if m not in message]
                if not errors[NON_FIELD_ERRORS]:
                    del errors[NON_FIELD_ERRORS]


class DocumentSerializer(UuidSerializer):
    """Documento con líneas anidadas: se escriben al crear y se reemplazan enteras mientras esté en `editable_status`."""

    editable_status: str
    line_model: type
    # Campo de la línea con una ubicación, y campo del documento con el almacén al que debe pertenecer.
    location_field: str
    warehouse_field: str

    def validate(self, attrs):
        # Las líneas no son un campo del modelo: se apartan para que la validación de restricciones no las vea.
        lines = attrs.pop("lines", None)
        attrs = super().validate(attrs)
        if self.instance is not None:
            self._check_editable(self.instance)
        warehouse = attrs.get(self.warehouse_field) or getattr(self.instance, self.warehouse_field, None)
        if lines is not None:
            locations = [line.get(self.location_field) for line in lines]
        elif self.instance is not None and self.warehouse_field in attrs:
            # Si cambia el almacén sin mandar líneas, las que ya hay deben caber en el nuevo.
            locations = [getattr(line, self.location_field) for line in self.instance.lines.select_related(
                f"{self.location_field}__zone")]
        else:
            return attrs
        errors = [
            {self.location_field: ["La ubicación no está en el almacén del documento."]}
            if loc and loc.zone.warehouse_id != warehouse.pk else {}
            for loc in locations
        ]
        if any(errors):
            raise serializers.ValidationError({"lines": errors})
        if lines is not None:
            attrs["lines"] = lines
        return attrs

    def _check_editable(self, document):
        # Fuera de su estado editable el documento es inmutable: lo cambian solo las acciones.
        if document.status != self.editable_status:
            raise serializers.ValidationError(
                {"non_field_errors": [f"El documento solo se puede editar en estado {status_label(self.editable_status)}."]}
            )

    @transaction.atomic
    def create(self, validated_data):
        lines = validated_data.pop("lines", [])
        document = super().create(validated_data)
        self._write_lines(document, lines)
        return document

    @transaction.atomic
    def update(self, instance, validated_data):
        lines = validated_data.pop("lines", None)
        # El objeto de la petición se leyó sin bloqueo: una acción pudo cambiar el estado desde entonces.
        # Se reescribe la fila bloqueada, no una copia vieja.
        locked = type(instance).objects.select_for_update(of=("self",)).get(pk=instance.pk)
        self._check_editable(locked)
        document = super().update(locked, validated_data)
        if lines is not None:
            document.lines.all().delete()
            self._write_lines(document, lines)
        return document

    def _write_lines(self, document, lines):
        self.line_model.objects.bulk_create(
            [self.line_model(**{document._meta.model_name: document}, **line) for line in lines]
        )


def _condition_fields(q):
    """Los campos que nombra una condición Q, también los de F() (p. ej. max >= F("min"))."""
    names = set()
    for child in q.children:
        if isinstance(child, Q):
            names |= _condition_fields(child)
        else:
            lookup, value = child
            names.add(lookup.split("__")[0])
            if isinstance(value, F):
                names.add(value.name)
    return names


def _field_refs(expression):
    """Las referencias F() dentro de una expresión, p. ej. Upper("sku")."""
    if isinstance(expression, F):
        yield expression
        return
    for inner in expression.get_source_expressions():
        yield from _field_refs(inner)


# La paginación se declara aquí y no en los ajustes de DRF: DRF importaría esta clase al cargar
# los viewsets, que se cargan desde este mismo módulo (import circular).
class UuidViewSet(viewsets.ModelViewSet):
    lookup_field = "uuid"
    pagination_class = Pagination


class UuidReadOnlyViewSet(viewsets.ReadOnlyModelViewSet):
    lookup_field = "uuid"
    pagination_class = Pagination


class OrgAutoSchema(AutoSchema):
    def get_override_parameters(self):
        header = OpenApiParameter("X-Organization", location=OpenApiParameter.HEADER, required=True, type=str)
        return [*super().get_override_parameters(), header]


class OrgScopedMixin:
    """Filtra por organización y almacén, y exige el rol `write_role` para escribir (None = solo lectura)."""

    # IsAuthenticated antes que OrganizationMember: sin sesión es 401 y no 404.
    permission_classes = [IsAuthenticated, OrganizationMember]
    schema = OrgAutoSchema()
    write_role: str | None = None

    def get_queryset(self):
        qs = super().get_queryset()
        if getattr(self, "swagger_fake_view", False):
            return qs.none()
        return scoped(qs, self.request.access)

    def initial(self, request, *args, **kwargs):
        super().initial(request, *args, **kwargs)
        if request.method not in SAFE_METHODS and self.write_role is None:
            raise MethodNotAllowed(request.method)
        # Antes de validar ningún cuerpo: ningún almacén da más nivel que la organización, así que con un rol
        # de organización por debajo del de escritura nada de lo que se mande puede acabar guardándose.
        if self.write_role is not None and self.action in WRITE_ACTIONS:
            require_role(request, self.write_role)

    def get_object(self):
        obj = super().get_object()
        # El almacén de origen se fija antes de que el serializer valide, sin depender de cómo copie el objeto.
        self._origin_warehouse = self._warehouse_of(obj)
        return obj

    def _warehouse_of(self, obj, creating=False):
        path = scope_of(type(obj)).warehouse
        # Un almacén recién creado aún no tiene accesos: su alta se decide por el rol de la organización.
        if path is None or (creating and path == "pk"):
            return None
        value = obj
        for part in path.split("__"):
            value = getattr(value, part, None)
            if value is None:
                return None
        return value

    def _check_write(self, obj, creating=False):
        require_role(self.request, self.write_role, self._warehouse_of(obj, creating))

    def perform_create(self, serializer):
        # Se comprueba tras guardar, cuando ya se sabe el almacén; si falla, se deshace.
        with transaction.atomic():
            self._check_write(serializer.save(), creating=True)

    def perform_update(self, serializer):
        # Antes y después: mover un objeto a otro almacén exige permiso en los dos.
        with transaction.atomic():
            require_role(self.request, self.write_role, self._origin_warehouse)
            self._check_write(serializer.save())

    def perform_destroy(self, instance):
        with transaction.atomic():
            self._check_write(instance)
            instance.delete()


class OrgViewSet(OrgScopedMixin, UuidViewSet):
    pass


class OrgReadOnlyViewSet(OrgScopedMixin, UuidReadOnlyViewSet):
    pass


# deadlock_detected y serialization_failure: la transacción se deshizo entera y repetirla es seguro.
RETRYABLE_SQLSTATES = {"40P01", "40001"}


def _sqlstate(exc):
    cause = exc.__cause__
    return getattr(cause, "sqlstate", None) or getattr(cause, "pgcode", None)


def exception_handler(exc, context):
    """Borrar algo que otros datos usan, o una carrera entre dos peticiones, es un 409 y no un 500."""
    response = drf_exception_handler(exc, context)
    if response is not None:
        return response
    if isinstance(exc, DomainError):
        return Response({"detail": str(exc)}, status=status.HTTP_400_BAD_REQUEST)
    if isinstance(exc, (ProtectedError, RestrictedError)):
        return Response({"detail": "Otros datos todavía usan esta fila."}, status=status.HTTP_409_CONFLICT)
    if isinstance(exc, OperationalError) and _sqlstate(exc) in RETRYABLE_SQLSTATES:
        return Response({"detail": "La operación ha chocado con otra; vuelve a intentarla."}, status=status.HTTP_409_CONFLICT)
    if isinstance(exc, IntegrityError):
        return Response({"detail": "Los datos incumplen una regla de la base de datos."}, status=status.HTTP_409_CONFLICT)
    return None
