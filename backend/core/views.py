import logging
import threading
import time

from django.conf import settings
from django.core.cache import cache
from django.db import connection
from rest_framework.decorators import api_view, authentication_classes, permission_classes, throttle_classes
from rest_framework.permissions import AllowAny
from rest_framework.response import Response

from common.storage import check_bucket
from common.throttling import PublicRateThrottle

logger = logging.getLogger(__name__)

# El resultado de /health/deep se reutiliza estos segundos en cada proceso (F12): es anónimo y cada
# sondeo consulta Postgres, escribe y lee en Redis y llama a R2. Una caída se ve en cuanto caduca.
HEALTH_DEEP_CACHE_SECONDS = 5
_cached = None  # (caduca, cuerpo, estado)
_lock = threading.Lock()


def reset_health_cache():
    """Olvida el último resultado (para los tests)."""
    global _cached
    _cached = None


def _probe_all():
    checks = {
        'database': _check(_check_database),
        'cache': _check(_check_cache),
        'storage': _check(check_bucket),
    }
    ok = all(value == 'ok' for value in checks.values())
    return {'status': 'ok' if ok else 'error', 'checks': checks}, 200 if ok else 503


def _health_deep_result():
    global _cached
    cached = _cached
    if cached and time.monotonic() < cached[0]:
        return cached[1], cached[2]
    # Con el cerrojo, mil peticiones a la vez con la caché vacía hacen un sondeo, no mil.
    with _lock:
        cached = _cached
        if cached and time.monotonic() < cached[0]:
            return cached[1], cached[2]
        body, code = _probe_all()
        _cached = (time.monotonic() + HEALTH_DEEP_CACHE_SECONDS, body, code)
        return body, code


# Comprueba las dependencias. No lo usan ni el ALB ni compose: si Redis o el bucket cayeran, sacarían
# todas las tareas del balanceador aunque la API pueda seguir sirviendo desde Postgres.
# Es para monitorización. Solo dice qué falla, sin el detalle del error.
# Anónimo: por eso lleva límite por IP y reutiliza el resultado unos segundos.
@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([PublicRateThrottle])
def health_deep(request):
    body, code = _health_deep_result()
    return Response(body, status=code)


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


@api_view(['GET'])
@authentication_classes([])
@permission_classes([AllowAny])
@throttle_classes([PublicRateThrottle])
def version(request):
    return Response({'version': settings.APP_VERSION})
