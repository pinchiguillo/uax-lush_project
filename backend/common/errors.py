from rest_framework import status
from rest_framework.exceptions import APIException


class DomainError(Exception):
    """Se ha roto una regla de negocio."""


class Conflict(APIException):
    """409: la petición choca con el estado actual (ya bloqueada, ya suspendida...)."""

    status_code = status.HTTP_409_CONFLICT
    default_detail = "The request conflicts with the current state."
    default_code = "conflict"
