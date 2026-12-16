"""Caché de lecturas que nunca tumba una petición.

La caché de Django no captura los errores de Redis: sin esto, Redis caído convierte cada
lectura cacheada en un 500. Aquí, si Redis falla, se calcula el valor desde la base de datos.
"""
import logging
import time

from django.core.cache import cache
from redis.exceptions import RedisError

logger = logging.getLogger(__name__)

# Tras un fallo, este proceso deja de probar Redis durante un rato: con el host sin responder,
# cada intento esperaría el socket_timeout (2 s) en todas las peticiones.
RETRY_AFTER = 30
_retry_at = 0.0


def get_or_set(key, compute, timeout):
    """Como cache.get_or_set, pero si Redis no responde devuelve compute() en vez de fallar."""
    global _retry_at
    if time.monotonic() >= _retry_at:
        try:
            return cache.get_or_set(key, compute, timeout)
        except RedisError:
            # Solo los errores de Redis: los de la base de datos (dentro de compute) siguen subiendo.
            logger.warning("Redis no responde; se lee de la base de datos durante %s s", RETRY_AFTER)
            _retry_at = time.monotonic() + RETRY_AFTER
    return compute()
