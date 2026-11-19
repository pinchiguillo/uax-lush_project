import logging

from django.conf import settings
from django.db import connection
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

logger = logging.getLogger(__name__)


# Ligero y a propósito sin tocar la base de datos: lo consultan el balanceador y el
# healthcheck de la imagen, y un failover o reinicio de RDS no debe sacar todas las
# tareas a la vez. Sin autenticación: SessionAuthentication cargaría la sesión desde
# la base de datos y daría un 500 si está caída.
@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def health(request):
    return Response({'status': 'ok'})


# Comprueba las dependencias. No lo usan ni el ALB ni compose: si la base de datos
# cayera, sacarían todas las tareas aunque la API aún pueda servir desde la caché.
# Es para monitorización. Solo dice qué falla, sin el detalle del error.
@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def health_deep(request):
    checks = {'database': _check(_check_database)}
    ok = all(value == 'ok' for value in checks.values())
    return Response({'status': 'ok' if ok else 'error', 'checks': checks}, status=200 if ok else 503)


def _check(probe):
    try:
        probe()
    except Exception as exc:
        # Solo el tipo de excepción, no el mensaje: podría traer host o credenciales.
        logger.warning('health/deep: %s falla (%s)', probe.__name__, type(exc).__name__)
        return 'error'
    return 'ok'


def _check_database():
    with connection.cursor() as cursor:
        cursor.execute('SELECT 1')


@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def version(request):
    return Response({'version': settings.APP_VERSION})
