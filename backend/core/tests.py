import json
import os
import urllib.request
from unittest import skipUnless

from unittest.mock import patch

from django.db import OperationalError
from django.test import SimpleTestCase, TestCase, override_settings

SMOKE_URL = os.environ.get('SMOKE_URL')


class HealthTests(TestCase):
    def test_health_ok(self):
        response = self.client.get('/health')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json(), {'status': 'ok'})

    def test_health_503_si_la_base_de_datos_esta_caida(self):
        with patch('django.db.backends.base.base.BaseDatabaseWrapper.cursor', side_effect=OperationalError('connection refused')):
            response = self.client.get('/health')
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json(), {'status': 'error', 'database': 'unavailable'})

    def test_health_no_filtra_el_error_de_la_base_de_datos(self):
        with patch('django.db.backends.base.base.BaseDatabaseWrapper.cursor', side_effect=OperationalError('password=secreto host=10.0.0.5')):
            response = self.client.get('/health')
        self.assertNotIn('secreto', response.content.decode())
        self.assertNotIn('10.0.0.5', response.content.decode())

    def test_health_se_recupera_cuando_vuelve_la_base_de_datos(self):
        with patch('django.db.backends.base.base.BaseDatabaseWrapper.cursor', side_effect=OperationalError('caída')):
            self.assertEqual(self.client.get('/health').status_code, 503)
        self.assertEqual(self.client.get('/health').status_code, 200)

    def test_health_only_get(self):
        response = self.client.post('/health')
        self.assertEqual(response.status_code, 405)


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
