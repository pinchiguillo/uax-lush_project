import json
import os
import runpy
import tempfile
import urllib.request
from pathlib import Path
from unittest import mock, skipUnless
from unittest.mock import patch

from django.conf import settings
from django.contrib.auth import get_user_model
from django.core.cache import cache
from django.db import OperationalError, connection
from django.test import SimpleTestCase, TestCase, override_settings

from common.testing import make_member, make_organization
from config.settings import load_env_file
from core.views import reset_health_cache
from organizations.models import OrgRole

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

    # Ligero: ni con la base de datos caída ni con una cookie de sesión debe fallar, para
    # que un failover de RDS no saque todas las tareas del balanceador a la vez.
    def test_health_no_depende_de_la_base_de_datos(self):
        self.client.force_login(get_user_model().objects.create_user(username='health', password='x'))
        with patch('django.db.backends.base.base.BaseDatabaseWrapper.cursor', side_effect=OperationalError('caída')):
            response = self.client.get('/health')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'status': 'ok'})

    # Con sesión: sin cookie, /health no llegaría a tocar nada que dependa de Redis.
    @override_settings(CACHES=REDIS_CAIDO)
    def test_health_no_depende_de_redis(self):
        self.client.force_login(get_user_model().objects.create_user(username='health', password='x'))
        response = self.client.get('/health')
        self.assertEqual(response.status_code, 200)

    # El ALB pide /health con la IP privada de la tarea como Host, que no está en ALLOWED_HOSTS.
    # Con un 400 el ALB daría todas las tareas por caídas y el despliegue no se estabilizaría.
    @override_settings(ALLOWED_HOSTS=['api.example.com'])
    def test_health_ok_con_el_host_del_balanceador(self):
        response = self.client.get('/health', HTTP_HOST='10.40.10.23:8000')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'status': 'ok'})

    # La excepción es solo /health: el resto de rutas siguen rechazando un Host desconocido.
    @override_settings(ALLOWED_HOSTS=['api.example.com'])
    def test_el_resto_de_rutas_siguen_validando_el_host(self):
        for path in ('/health/deep', '/version', '/api/categories'):
            with self.subTest(path=path), self.assertLogs('django.security.DisallowedHost', 'ERROR'):
                response = self.client.get(path, HTTP_HOST='10.40.10.23:8000')
            self.assertEqual(response.status_code, 400)


class HealthDeepTests(TestCase):
    def test_health_deep_ok(self):
        response = self.client.get('/health/deep')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'status': 'ok', 'checks': {'database': 'ok', 'cache': 'ok', 'storage': 'ok'}})

    def test_health_deep_503_si_la_base_de_datos_esta_caida(self):
        with patch('django.db.backends.base.base.BaseDatabaseWrapper.cursor', side_effect=OperationalError('connection refused')):
            with self.assertLogs('core.views', level='WARNING'):
                response = self.client.get('/health/deep')
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {'status': 'error', 'checks': {'database': 'error', 'cache': 'ok', 'storage': 'ok'}})

    def test_health_deep_no_filtra_el_error_de_la_base_de_datos(self):
        with patch('django.db.backends.base.base.BaseDatabaseWrapper.cursor', side_effect=OperationalError('password=secreto host=10.0.0.5')):
            with self.assertLogs('core.views', level='WARNING'):
                response = self.client.get('/health/deep')
        self.assertNotIn('secreto', response.content.decode())
        self.assertNotIn('10.0.0.5', response.content.decode())

    def test_health_deep_se_recupera_cuando_vuelve_la_base_de_datos(self):
        cursor_real = connection.cursor
        intentos = []

        # Falla la primera comprobación y deja pasar la siguiente a la base de datos real:
        # así se ejerce de verdad la recuperación, no una segunda petición normal.
        def falla_solo_la_primera(*args, **kwargs):
            intentos.append(None)
            if len(intentos) == 1:
                raise OperationalError('caída')
            return cursor_real(*args, **kwargs)

        with patch('django.db.backends.base.base.BaseDatabaseWrapper.cursor', side_effect=falla_solo_la_primera):
            with self.assertLogs('core.views', level='WARNING'):
                self.assertEqual(self.client.get('/health/deep').status_code, 503)
            # El 503 se reutiliza unos segundos (F12): se simula que ya han pasado.
            reset_health_cache()
            self.assertEqual(self.client.get('/health/deep').status_code, 200)

    @override_settings(CACHES=REDIS_CAIDO)
    def test_health_deep_redis_caido(self):
        with self.assertLogs('core.views', level='WARNING'):
            response = self.client.get('/health/deep')
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {'status': 'error', 'checks': {'database': 'ok', 'cache': 'error', 'storage': 'ok'}})


class VersionTests(TestCase):
    @override_settings(APP_VERSION='9.9.9')
    def test_version_reads_settings(self):
        response = self.client.get('/version')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'version': '9.9.9'})


class EnvFileTests(SimpleTestCase):
    def test_carga_el_env_sin_pisar_el_entorno(self):
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / '.env'
            path.write_text('# comentario\nLUSH_TEST_NUEVA=desde-env\nLUSH_TEST_FIJADA=desde-env\n\n', encoding='utf-8')
            with mock.patch.dict(os.environ, {'LUSH_TEST_FIJADA': 'del-entorno'}):
                load_env_file(path)
                self.assertEqual(os.environ['LUSH_TEST_NUEVA'], 'desde-env')
                self.assertEqual(os.environ['LUSH_TEST_FIJADA'], 'del-entorno')
            self.assertNotIn('LUSH_TEST_NUEVA', os.environ)

    def test_sin_fichero_no_hace_nada(self):
        load_env_file(Path('/no/existe/.env'))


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
        user = get_user_model().objects.create_user(username='cache', password='x')
        org = make_organization()
        make_member(user, org, OrgRole.VIEWER)
        self.client.force_login(user)
        response = self.client.get('/api/categories', HTTP_X_ORGANIZATION=str(org.uuid))
        self.assertEqual(response.status_code, 200)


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
