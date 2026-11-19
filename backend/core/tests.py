import json
import os
import urllib.request
from unittest import skipUnless
from unittest.mock import patch

from django.contrib.auth import get_user_model
from django.db import OperationalError, connection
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

    # Ligero: ni con la base de datos caída ni con una cookie de sesión debe fallar, para
    # que un failover de RDS no saque todas las tareas del balanceador a la vez.
    def test_health_no_depende_de_la_base_de_datos(self):
        self.client.force_login(get_user_model().objects.create_user(username='health', password='x'))
        with patch('django.db.backends.base.base.BaseDatabaseWrapper.cursor', side_effect=OperationalError('caída')):
            response = self.client.get('/health')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'status': 'ok'})


class HealthDeepTests(TestCase):
    def test_health_deep_ok(self):
        response = self.client.get('/health/deep')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'status': 'ok', 'checks': {'database': 'ok'}})

    def test_health_deep_503_si_la_base_de_datos_esta_caida(self):
        with patch('django.db.backends.base.base.BaseDatabaseWrapper.cursor', side_effect=OperationalError('connection refused')):
            with self.assertLogs('core.views', level='WARNING'):
                response = self.client.get('/health/deep')
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {'status': 'error', 'checks': {'database': 'error'}})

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
            self.assertEqual(self.client.get('/health/deep').status_code, 200)


class VersionTests(TestCase):
    @override_settings(APP_VERSION='9.9.9')
    def test_version_reads_settings(self):
        response = self.client.get('/version')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'version': '9.9.9'})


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
