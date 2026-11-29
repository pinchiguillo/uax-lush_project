"""API Admin* de Cognito: las acciones del backoffice sobre las cuentas de las personas.

Lo usa el staff (bloquear, cerrar sesiones, restablecer MFA o contraseña). En dev habla con
cognito-local (COGNITO_ENDPOINT_URL); en producción con AWS, con el rol IAM de la tarea.
"""
import logging
from functools import cache

import boto3
from botocore.config import Config
from botocore.exceptions import BotoCoreError, ClientError
from django.conf import settings

from common.errors import Conflict

from .authentication import ServiceUnavailable

# Errores que dependen de la persona, no de Cognito: son un 409, no un fallo pasajero.
_PERSON_ERRORS = ("UserNotFoundException", "InvalidParameterException")

logger = logging.getLogger(__name__)


@cache
def _client():
    conf = settings.COGNITO
    return boto3.client(
        "cognito-idp",
        endpoint_url=conf["ENDPOINT_URL"],
        region_name=conf["REGION"],
        # Una petición del staff no debe quedarse colgada esperando a Cognito.
        config=Config(connect_timeout=2, read_timeout=5, retries={"max_attempts": 2}),
    )


def call(operation: str, user, **params) -> dict:
    """Llama a `operation` (p. ej. "admin_disable_user") sobre la cuenta de Cognito de `user`."""
    conf = settings.COGNITO
    identity = user.cognito_identities.filter(issuer=conf["ISSUER"]).first()
    if identity is None:
        raise Conflict("Esta persona no tiene cuenta en Cognito.")
    try:
        # Cognito acepta el sub como Username aunque el pool use el correo como alias.
        return getattr(_client(), operation)(UserPoolId=conf["USER_POOL_ID"], Username=identity.sub, **params)
    except ClientError as error:
        if error.response["Error"]["Code"] in _PERSON_ERRORS:
            raise Conflict(error.response["Error"]["Message"]) from error
        # Al cliente le llega un 503; el código real (p. ej. AccessDenied por falta de permiso
        # IAM) queda en el log para no confundirlo con una caída de Cognito.
        logger.error("Cognito %s failed: %s", operation, error.response["Error"].get("Code"))
        raise ServiceUnavailable("El servicio de identidades no está disponible.") from error
    except BotoCoreError as error:
        raise ServiceUnavailable("El servicio de identidades no está disponible.") from error
