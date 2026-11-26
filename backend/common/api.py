"""Piezas comunes de la capa web.

Los recursos se identifican por su uuid y el id numérico no sale de la base de datos.
Las usan los api.py de cada módulo.
"""
from copy import copy

from django.core.exceptions import NON_FIELD_ERRORS
from django.core.exceptions import ValidationError as DjangoValidationError
from django.db import IntegrityError
from django.db.models import F, ProtectedError, RestrictedError, UniqueConstraint
from rest_framework import serializers, status, viewsets
from rest_framework.pagination import LimitOffsetPagination
from rest_framework.response import Response
from rest_framework.settings import api_settings
from rest_framework.views import exception_handler as drf_exception_handler

from organizations.models import Organization


class Pagination(LimitOffsetPagination):
    # Sin tope, un solo GET de los movimientos o de la auditoría devolvería todas las filas.
    default_limit = 50
    max_limit = 200


class UuidRelatedField(serializers.SlugRelatedField):
    """Relación que entra y sale por uuid."""

    def __init__(self, **kwargs):
        super().__init__(slug_field="uuid", **kwargs)


class UuidSerializer(serializers.ModelSerializer):
    """Serializer base: las relaciones van por uuid y el modelo comprueba sus restricciones antes de guardar."""

    serializer_related_field = UuidRelatedField

    def validate(self, attrs):
        attrs = super().validate(attrs)
        # Provisional hasta que la API se filtre por organización: las altas van a la primera.
        if self.instance is None and any(f.name == "organization" for f in self.Meta.model._meta.fields):
            attrs.setdefault("organization", Organization.objects.order_by("pk").first())
        # Se prueban las restricciones del modelo (CHECK y UNIQUE) sobre el dato tal como quedaría.
        # Así un SKU repetido o una cantidad negativa son un 400 con su motivo y no un error al guardar.
        candidate = copy(self.instance) if self.instance is not None else self.Meta.model()
        for name, value in attrs.items():
            setattr(candidate, name, value)
        try:
            candidate.validate_constraints()
        except DjangoValidationError as error:
            errors = error.message_dict
            self._move_unique_errors_to_field(candidate, errors)
            # Django llama __all__ a los errores del objeto entero. DRF los llama non_field_errors.
            if NON_FIELD_ERRORS in errors:
                errors[api_settings.NON_FIELD_ERRORS_KEY] = errors.pop(NON_FIELD_ERRORS)
            raise serializers.ValidationError(errors)
        return attrs

    @staticmethod
    def _move_unique_errors_to_field(candidate, errors):
        """Un UNIQUE que, sin la organización, afecta a un solo campo se informa en ese campo.

        Django solo lo hace con los UNIQUE de un único campo; los de (organización, campo) y los
        de expresión (Upper) salen como errores del objeto entero.
        """
        for constraint in candidate._meta.constraints:
            if not isinstance(constraint, UniqueConstraint) or NON_FIELD_ERRORS not in errors:
                continue
            names = set(constraint.fields) | {
                e.name for expr in constraint.expressions for e in _field_refs(expr)
            }
            names.discard("organization")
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


def exception_handler(exc, context):
    """Borrar algo que otros datos usan, o una carrera entre dos peticiones, es un 409 y no un 500."""
    response = drf_exception_handler(exc, context)
    if response is not None:
        return response
    if isinstance(exc, (ProtectedError, RestrictedError)):
        return Response({"detail": "The row is still used by other data."}, status=status.HTTP_409_CONFLICT)
    if isinstance(exc, IntegrityError):
        return Response({"detail": "The data breaks a rule of the database."}, status=status.HTTP_409_CONFLICT)
    return None
