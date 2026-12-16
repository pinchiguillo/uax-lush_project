"""Autenticación de la API con los tokens de Cognito (Bearer, ADR-011)."""
from drf_spectacular.extensions import OpenApiAuthenticationExtension
from rest_framework import authentication, exceptions, status

from . import cognito


class ServiceUnavailable(exceptions.APIException):
    """503: fallo de infraestructura (el JWKS no se pudo cargar), no un token inválido."""

    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "El servicio de autenticación no está disponible por ahora."
    default_code = "service_unavailable"


class CognitoAuthentication(authentication.BaseAuthentication):
    """Valida el `Authorization: Bearer <jwt>` de Cognito y devuelve el usuario enlazado.

    Si no hay cabecera, o es de otro esquema, devuelve None para que lo intente la
    siguiente clase (SessionAuthentication, que solo usan los tests con `force_login`).
    """

    keyword = "Bearer"

    def authenticate(self, request):
        header = authentication.get_authorization_header(request).decode("latin-1")
        parts = header.split()
        if not parts or parts[0].lower() != self.keyword.lower():
            return None
        if len(parts) == 1:
            raise exceptions.AuthenticationFailed("No hay token después de Bearer.")
        if len(parts) > 2:
            raise exceptions.AuthenticationFailed("El token Bearer no puede contener espacios.")

        try:
            claims = cognito.validate_token(parts[1])
        except cognito.CognitoUnavailable as error:
            # No se pudo cargar el JWKS: un 401 diría "token malo"; esto es un fallo pasajero.
            raise ServiceUnavailable() from error
        except cognito.CognitoError as error:
            raise exceptions.AuthenticationFailed(str(error)) from error

        user = cognito.get_or_link_user(claims)
        if not user.is_active:
            raise exceptions.AuthenticationFailed("El usuario está inactivo.")
        return (user, parts[1])

    def authenticate_header(self, request):
        # Hace que DRF conteste 401 (y no 403) cuando falta o falla el Bearer.
        return self.keyword


class CognitoAuthenticationScheme(OpenApiAuthenticationExtension):
    """Describe el Bearer de Cognito en el esquema OpenAPI."""

    target_class = CognitoAuthentication
    name = "cognitoBearer"

    def get_security_definition(self, auto_schema):
        return {"type": "http", "scheme": "bearer", "bearerFormat": "JWT"}
