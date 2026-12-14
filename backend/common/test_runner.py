"""Runner de tests que deja la caché en memoria limpia antes de cada test.

Los límites de peticiones cuentan en la caché, que sobrevive de un test al siguiente, y SQLite
reutiliza los ids de usuario al deshacer cada test: sin esto, un test heredaría los contadores del
anterior y recibiría un 429 que no le toca. Con Redis real (compose) no se toca: no hace falta, los
ids de Postgres no se reutilizan, y limpiarlo borraría los datos de desarrollo.
"""
import unittest

from django.core.cache import caches
from django.core.cache.backends.locmem import LocMemCache
from django.test.runner import DiscoverRunner

from common import throttling
from core import views


class IsolatedCacheRunner(DiscoverRunner):
    def get_resultclass(self):
        base = super().get_resultclass() or unittest.TextTestResult

        class Result(base):
            def startTest(self, test):
                default = caches["default"]
                if isinstance(default, LocMemCache):
                    default.clear()
                # Estado en memoria del proceso que también sobrevive de un test al siguiente.
                throttling.reset()
                views.reset_health_cache()
                super().startTest(test)

        return Result
