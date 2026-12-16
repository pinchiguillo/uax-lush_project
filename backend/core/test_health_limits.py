"""F12: /health/deep es anónimo, así que no puede sondear Postgres, Redis y R2 en cada petición."""
from unittest import mock

from django.test import TestCase, override_settings

from common import throttling
from common.throttling import PublicRateThrottle
from core import views

from .tests import REDIS_CAIDO


class HealthDeepCostTests(TestCase):
    def counting(self, name):
        """Parchea una sonda para contar cuántas veces se ejecuta de verdad."""
        real = getattr(views, name)
        calls = []

        def probe():
            calls.append(None)
            return real()

        probe.__name__ = real.__name__
        return mock.patch.object(views, name, probe), calls

    def test_repeated_calls_probe_the_dependencies_once(self):
        # Antes cada petición hacía SELECT 1, escribía y leía en Redis y llamaba a R2.
        patch, calls = self.counting("_check_database")
        with patch:
            first = self.client.get("/health/deep")
            second = self.client.get("/health/deep")
            third = self.client.get("/health/deep")
        self.assertEqual(len(calls), 1)
        self.assertEqual((first.status_code, second.status_code, third.status_code), (200, 200, 200))
        self.assertEqual(first.json(), third.json())

    def test_the_result_is_probed_again_after_the_cache_expires(self):
        patch, calls = self.counting("_check_database")
        with patch, mock.patch.object(views, "HEALTH_DEEP_CACHE_SECONDS", 0):
            self.client.get("/health/deep")
            self.client.get("/health/deep")
        self.assertEqual(len(calls), 2)

    def test_a_failure_is_reported_and_not_hidden_by_an_earlier_ok(self):
        # La caché dura segundos: una caída se ve en cuanto caduca, no se queda en «ok».
        def database_down():
            raise RuntimeError("caída")

        with mock.patch.object(views, "HEALTH_DEEP_CACHE_SECONDS", 0):
            self.assertEqual(self.client.get("/health/deep").status_code, 200)
            with mock.patch.object(views, "_check_database", database_down), \
                    self.assertLogs("core.views", level="WARNING"):
                self.assertEqual(self.client.get("/health/deep").status_code, 503)


class AnonymousThrottleTests(TestCase):
    def test_anonymous_endpoints_are_throttled_per_client(self):
        with mock.patch.object(PublicRateThrottle, "rate", "3/min"):
            for path in ("/health/deep", "/version"):
                with self.subTest(path=path):
                    throttling_cache_reset()
                    for _ in range(3):
                        self.assertEqual(self.client.get(path).status_code, 200)
                    self.assertEqual(self.client.get(path).status_code, 429)

    def test_a_spoofed_forwarded_for_does_not_buy_a_new_counter(self):
        # Detrás del ALB, la IP real es la última de X-Forwarded-For; lo anterior lo escribe el cliente.
        with mock.patch.object(PublicRateThrottle, "rate", "1/min"):
            self.assertEqual(self.client.get("/version", HTTP_X_FORWARDED_FOR="1.1.1.1, 9.9.9.9").status_code, 200)
            self.assertEqual(self.client.get("/version", HTTP_X_FORWARDED_FOR="2.2.2.2, 9.9.9.9").status_code, 429)
            # Otro cliente real sí tiene el suyo.
            self.assertEqual(self.client.get("/version", HTTP_X_FORWARDED_FOR="1.1.1.1, 8.8.8.8").status_code, 200)

    @override_settings(CACHES=REDIS_CAIDO)
    def test_a_redis_outage_does_not_turn_the_anonymous_endpoints_into_500(self):
        with mock.patch.object(throttling, "_skip_until", 0.0):
            with self.assertLogs("common.throttling", level="WARNING"):
                response = self.client.get("/version")
        self.assertEqual(response.status_code, 200)


def throttling_cache_reset():
    from django.core.cache import cache

    cache.clear()
