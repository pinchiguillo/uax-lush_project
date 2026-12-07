"""Límites de peticiones que nunca tumban la API.

El contador de DRF vive en la caché (Redis en producción) y la caché de Django no captura los
errores de Redis: sin esto, un Redis caído convertiría cada petición limitada en un 500. Aquí, si
Redis falla, se deja pasar (el límite es una defensa extra, no una condición para servir).
"""
import logging
import time

from redis.exceptions import RedisError
from rest_framework.permissions import SAFE_METHODS
from rest_framework.throttling import UserRateThrottle

logger = logging.getLogger(__name__)

# Tras un fallo, este proceso deja de consultar Redis un rato: con el host sin responder, cada
# petición esperaría el socket_timeout (2 s). Como common.cache.RETRY_AFTER.
RETRY_AFTER = 30
_skip_until = 0.0


class FailOpenMixin:
    """Si Redis no responde, la petición pasa."""

    def allow_request(self, request, view):
        global _skip_until
        if time.monotonic() < _skip_until:
            return True
        try:
            return super().allow_request(request, view)
        except RedisError:
            logger.warning("Redis no responde; sin límite de peticiones durante %s s", RETRY_AFTER)
            _skip_until = time.monotonic() + RETRY_AFTER
            return True


class WriteRateThrottle(FailOpenMixin, UserRateThrottle):
    """Límite por usuario a las escrituras (POST, PUT, PATCH, DELETE); las lecturas no cuentan.

    300 por minuto son 5 por segundo sostenidos: un operario escaneando artículos no se acerca,
    y un script que inunde la API sí.
    """

    scope = "write"
    rate = "300/min"

    def allow_request(self, request, view):
        if request.method in SAFE_METHODS:
            return True
        return super().allow_request(request, view)
