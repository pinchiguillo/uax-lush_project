"""Autenticación de la API con los tokens de Cognito (Bearer, ADR-011)."""
from rest_framework import authentication, exceptions

from . import cognito


class CognitoAuthentication(authentication.BaseAuthentication):
    """Valida el `Authorization: Bearer <jwt>` de Cognito y devuelve el usuario enlazado.

    Si no hay cabecera, o es de otro esquema, devuelve None para que lo intente la
    siguiente clase (SessionAuthentication, que usa el admin de Django).
    """

    keyword = "Bearer"

    def authenticate(self, request):
        header = authentication.get_authorization_header(request).decode("latin-1")
        parts = header.split()
        if not parts or parts[0].lower() != self.keyword.lower():
            return None
        if len(parts) == 1:
            raise exceptions.AuthenticationFailed("No token found after Bearer.")
        if len(parts) > 2:
            raise exceptions.AuthenticationFailed("The Bearer token must not contain spaces.")

        try:
            claims = cognito.validate_token(parts[1])
        except cognito.CognitoError as error:
            raise exceptions.AuthenticationFailed(str(error))

        user = cognito.get_or_link_user(claims)
        if not user.is_active:
            raise exceptions.AuthenticationFailed("The user is inactive.")
        return (user, parts[1])

    def authenticate_header(self, request):
        # Hace que DRF conteste 401 (y no 403) cuando falta o falla el Bearer.
        return self.keyword
