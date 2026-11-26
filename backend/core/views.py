import logging

from django.conf import settings
from django.core.cache import cache
from django.db import connection
from drf_spectacular.utils import extend_schema
from rest_framework.decorators import api_view, authentication_classes, permission_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from common.storage import check_bucket

logger = logging.getLogger(__name__)


# Ligero y a propósito sin tocar la base de datos: lo consultan el balanceador y el
# healthcheck de la imagen, y un failover o reinicio de RDS no debe sacar todas las
# tareas a la vez. Sin autenticación: SessionAuthentication cargaría la sesión desde
# la base de datos y daría un 500 si está caída, un Bearer caducado no debe dar 401 en
# un endpoint de estado, ni uno válido hacer que /health descargue el JWKS o cree un usuario.
# Sondas de infraestructura: no son parte de la API pública.
@extend_schema(exclude=True)
@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def health(request):
    return Response({'status': 'ok'})


# Comprueba las dependencias. No lo usan ni el ALB ni compose: si Redis o el bucket cayeran, sacarían
# todas las tareas del balanceador aunque la API pueda seguir sirviendo desde Postgres.
# Es para monitorización. Solo dice qué falla, sin el detalle del error.
# Sondas de infraestructura: no son parte de la API pública.
@extend_schema(exclude=True)
@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def health_deep(request):
    checks = {
        'database': _check(_check_database),
        'cache': _check(_check_cache),
        'storage': _check(check_bucket),
    }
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


def _check_cache():
    # Ida y vuelta: un PING no detecta un Redis que acepta conexiones pero no escribe.
    cache.set('health:deep', 1, 10)
    if cache.get('health:deep') != 1:
        raise RuntimeError('la caché no devuelve lo escrito')


# Sondas de infraestructura: no son parte de la API pública.
@extend_schema(exclude=True)
@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
def version(request):
    return Response({'version': settings.APP_VERSION})
