import json
import os
import runpy
import urllib.request
from unittest import mock, skipUnless

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, override_settings

SMOKE_URL = os.environ.get('SMOKE_URL')


def caches_con(redis_url):
    """CACHES tal como lo calcula settings.py con ese REDIS_URL (None: sin la variable)."""
    env = {k: v for k, v in os.environ.items() if k != 'REDIS_URL'}
    if redis_url:
        env['REDIS_URL'] = redis_url
    with mock.patch.dict(os.environ, env, clear=True):
        return runpy.run_path(str(settings.BASE_DIR / 'config' / 'settings.py'))['CACHES']


# Puerto 1: nadie escucha, la conexión se rechaza al momento.
REDIS_CAIDO = caches_con('redis://:clave@127.0.0.1:1/0')


class HealthTests(TestCase):
    def test_health_ok(self):
        response = self.client.get('/health')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'status': 'ok'})

    def test_health_only_get(self):
        response = self.client.post('/health')
        self.assertEqual(response.status_code, 405)

    # Con sesión: sin cookie, /health no llegaría a tocar nada que dependa de Redis.
    @override_settings(CACHES=REDIS_CAIDO)
    def test_health_no_depende_de_redis(self):
        self.client.force_login(get_user_model().objects.create_user(username='health', password='x'))
        response = self.client.get('/health')
        self.assertEqual(response.status_code, 200)


class HealthDeepTests(TestCase):
    def test_health_deep_ok(self):
        response = self.client.get('/health/deep')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'status': 'ok', 'checks': {'database': 'ok', 'cache': 'ok'}})

    @override_settings(CACHES=REDIS_CAIDO)
    def test_health_deep_redis_caido(self):
        with self.assertLogs('core.views', level='ERROR'):
            response = self.client.get('/health/deep')
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {'status': 'error', 'checks': {'database': 'ok', 'cache': 'error'}})


class VersionTests(TestCase):
    @override_settings(APP_VERSION='9.9.9')
    def test_version_reads_settings(self):
        response = self.client.get('/version')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'version': '9.9.9'})


# Ejecutan settings.py de verdad: un dict escrito en el test no detectaría un cambio allí.
class CacheConfigTests(SimpleTestCase):
    def test_sin_redis_url_usa_memoria(self):
        self.assertEqual(caches_con(None)['default']['BACKEND'], 'django.core.cache.backends.locmem.LocMemCache')

    def test_con_redis_url_usa_redis(self):
        default = caches_con('redis://:clave@redis:6379/0')['default']
        self.assertEqual(default['BACKEND'], 'django.core.cache.backends.redis.RedisCache')
        self.assertEqual(default['LOCATION'], 'redis://:clave@redis:6379/0')
        self.assertEqual(default['KEY_PREFIX'], 'lush')
        self.assertEqual(default['OPTIONS']['socket_timeout'], 2)
        self.assertEqual(default['OPTIONS']['socket_connect_timeout'], 2)

    def test_rediss_usa_tls(self):
        from redis.connection import SSLConnection

        with override_settings(CACHES=caches_con('rediss://:token@cache.example:6379/0')):
            client = cache._cache.get_client(write=True)
            self.assertIs(client.connection_pool.connection_class, SSLConnection)


class CacheTests(TestCase):
    def test_cache_roundtrip(self):
        cache.set('tests:roundtrip', {'ok': 1}, 30)
        self.assertEqual(cache.get('tests:roundtrip'), {'ok': 1})
        cache.delete('tests:roundtrip')

    # Las sesiones van a Postgres: con Redis caído, la API sigue atendiendo a quien ha iniciado sesión.
    @override_settings(CACHES=REDIS_CAIDO)
    def test_la_sesion_no_depende_de_redis(self):
        self.client.force_login(get_user_model().objects.create_user(username='cache', password='x'))
        self.assertEqual(self.client.get('/api/categories').status_code, 200)


@skipUnless(SMOKE_URL, 'SMOKE_URL no definido: smoke test omitido')
class SmokeTests(SimpleTestCase):
    """Contra el servidor levantado, no contra el test client."""

    def get(self, path):
        with urllib.request.urlopen(f'{SMOKE_URL}{path}', timeout=5) as response:
            return response.status, json.loads(response.read())

    def test_health_en_vivo(self):
        status, body = self.get('/health')
        self.assertEqual(status, 200)
        self.assertEqual(body, {'status': 'ok'})

    def test_version_en_vivo(self):
        status, body = self.get('/version')
        self.assertEqual(status, 200)
        self.assertIn('version', body)
