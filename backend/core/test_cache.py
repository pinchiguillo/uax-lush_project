"""common.cache: una lectura cacheada nunca devuelve 500 porque Redis no responda."""
from unittest import mock

from django.core.cache import cache as django_cache
from django.test import SimpleTestCase, override_settings
from redis.exceptions import ConnectionError as RedisConnectionError
from rest_framework.test import APITestCase

from common import cache
from common.testing import make_member, make_organization, make_user, make_warehouse
from organizations.models import OrgRole

from .tests import REDIS_CAIDO


def _reset_breaker(test):
    patcher = mock.patch.object(cache, "_retry_at", 0.0)
    patcher.start()
    test.addCleanup(patcher.stop)


class GetOrSetTests(SimpleTestCase):
    def setUp(self):
        django_cache.clear()
        _reset_breaker(self)

    def test_caches_while_redis_works(self):
        compute = mock.Mock(return_value=7)
        self.assertEqual((cache.get_or_set("k", compute, 60), cache.get_or_set("k", compute, 60)), (7, 7))
        compute.assert_called_once()

    @override_settings(CACHES=REDIS_CAIDO)
    def test_redis_down_reads_the_database_and_logs(self):
        with self.assertLogs("common.cache", "WARNING"):
            self.assertEqual(cache.get_or_set("k", lambda: 7, 60), 7)

    def test_after_a_failure_redis_is_not_tried_again_for_a_while(self):
        # Con Redis colgado, cada intento costaría el timeout del socket: tras el primero, se salta.
        with mock.patch.object(django_cache, "get_or_set", side_effect=RedisConnectionError) as redis, \
                self.assertLogs("common.cache", "WARNING"):
            self.assertEqual([cache.get_or_set("k", lambda: 7, 60) for _ in range(3)], [7, 7, 7])
        redis.assert_called_once()

    def test_database_errors_are_not_hidden(self):
        with self.assertRaises(ZeroDivisionError):
            cache.get_or_set("k", lambda: 1 / 0, 60)


@override_settings(CACHES=REDIS_CAIDO)
class ReportsWithRedisDownTests(APITestCase):
    """El panel y la analítica cacheaban con django.core.cache y daban 500 con Redis caído."""

    def setUp(self):
        _reset_breaker(self)
        self.org = make_organization("Acme")
        make_warehouse("W1", self.org)
        user = make_user("ana")
        make_member(user, self.org, OrgRole.ADMINISTRATOR)
        self.client.force_login(user)

    def test_dashboard_and_analytics_answer_from_the_database(self):
        for path in ("/api/dashboard", "/api/reports/analytics"):
            with self.subTest(path=path), self.assertLogs("common.cache", "WARNING"):
                _reset_breaker(self)
                response = self.client.get(path, HTTP_X_ORGANIZATION=str(self.org.uuid))
                self.assertEqual(response.status_code, 200, response.content)
