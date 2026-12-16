from rest_framework import status
from rest_framework.exceptions import APIException


class DomainError(Exception):
    """Se ha roto una regla de negocio."""


class Conflict(APIException):
    """409: la petición choca con el estado actual (ya bloqueada, ya suspendida...)."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "La petición choca con el estado actual."
    default_code = "conflict"


class PayloadTooLarge(APIException):
    """413: el cuerpo de la petición pasa del máximo (common.limits)."""

    status_code = status.HTTP_413_REQUEST_ENTITY_TOO_LARGE
    default_detail = "El cuerpo de la petición es demasiado grande."
    default_code = "payload_too_large"


# Nombre en español de los estados de los modelos (los valores de la base siguen en inglés).
STATUS_LABELS = {
    "PENDING": "pendiente", "PICKING": "en preparación", "PACKED": "empaquetado", "SHIPPED": "expedido",
    "CANCELLED": "cancelado", "DRAFT": "borrador", "CONFIRMED": "confirmado", "IN_TRANSIT": "en tránsito",
    "RECEIVED": "recibido", "EXPECTED": "previsto", "INCIDENT": "con incidencia", "OPEN": "abierto",
    "PENDING_APPROVAL": "pendiente de aprobación", "APPROVED": "aprobado", "REJECTED": "rechazado",
    "PROPOSED": "propuesto", "AVAILABLE": "disponible", "QC_HOLD": "en control de calidad", "BLOCKED": "bloqueado",
}


def status_label(value) -> str:
    """«estado» para un mensaje: el nombre en español, o el valor tal cual si no está en la tabla."""
    return f"«{STATUS_LABELS.get(str(value), str(value))}»"
