import json
import os
import urllib.request
from unittest import skipUnless

from django.conf import settings
from django.contrib.auth import get_user_model
from django.contrib.sessions.models import Session
from django.core.cache import cache
from django.test import SimpleTestCase, TestCase, override_settings

SMOKE_URL = os.environ.get('SMOKE_URL')


class HealthTests(TestCase):
    def test_health_ok(self):
        response = self.client.get('/health')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'status': 'ok'})

    def test_health_only_get(self):
        response = self.client.post('/health')
        self.assertEqual(response.status_code, 405)


class HealthDeepTests(TestCase):
    def test_health_deep_ok(self):
        response = self.client.get('/health/deep')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'status': 'ok', 'checks': {'database': 'ok', 'cache': 'ok'}})

    # Puerto 1: nadie escucha, la conexión se rechaza al momento.
    @override_settings(CACHES={'default': {
        'BACKEND': 'django.core.cache.backends.redis.RedisCache',
        'LOCATION': 'redis://127.0.0.1:1/0',
        'OPTIONS': {'socket_connect_timeout': 1, 'socket_timeout': 1},
    }})
    def test_health_deep_redis_caido(self):
        with self.assertLogs('core.views', level='ERROR'):
            response = self.client.get('/health/deep')
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {'status': 'error', 'checks': {'database': 'ok', 'cache': 'error'}})

    # Redis caído no afecta al healthcheck del ALB y de compose.
    @override_settings(CACHES={'default': {
        'BACKEND': 'django.core.cache.backends.redis.RedisCache',
        'LOCATION': 'redis://127.0.0.1:1/0',
    }})
    def test_health_no_depende_de_redis(self):
        response = self.client.get('/health')
        self.assertEqual(response.status_code, 200)

    @override_settings(CACHES={'default': {
        'BACKEND': 'django.core.cache.backends.redis.RedisCache',
        'LOCATION': 'rediss://:token@cache.example:6379/0',
    }})
    def test_rediss_usa_tls(self):
        from redis.connection import SSLConnection

        client = cache._cache.get_client(write=True)
        self.assertIs(client.connection_pool.connection_class, SSLConnection)


class VersionTests(TestCase):
    @override_settings(APP_VERSION='9.9.9')
    def test_version_reads_settings(self):
        response = self.client.get('/version')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'version': '9.9.9'})


class CacheTests(TestCase):
    def test_cache_roundtrip(self):
        cache.set('tests:roundtrip', {'ok': 1}, 30)
        self.assertEqual(cache.get('tests:roundtrip'), {'ok': 1})
        cache.delete('tests:roundtrip')

    def test_session_cached_db(self):
        self.assertEqual(settings.SESSION_ENGINE, 'django.contrib.sessions.backends.cached_db')
        user = get_user_model().objects.create_user(username='cache', password='x')
        self.client.force_login(user)
        session_key = self.client.session.session_key
        # La sesión queda en la caché y en la base.
        self.assertIsNotNone(cache.get(f'django.contrib.sessions.cached_db{session_key}'))
        self.assertTrue(Session.objects.filter(session_key=session_key).exists())


@skipUnless(SMOKE_URL,'SMOKE_URL no definido: smoke test omitido')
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
