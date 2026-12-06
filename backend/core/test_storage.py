import os
import runpy
import urllib.error
import urllib.request
import uuid
from unittest import mock, skipUnless
from urllib.parse import urlsplit

import boto3
from django.conf import settings
from django.core.files.base import ContentFile
from django.core.files.storage import FileSystemStorage, default_storage, storages
from django.test import SimpleTestCase, TestCase, override_settings
from storages.backends.s3 import S3Storage

from common.storage import check_bucket, signed_url

# MinIO del stack publicado en el host (make tests lo pasa con las credenciales).
MINIO_URL = os.environ.get('MINIO_URL')


def s3_settings(**env):
    """STORAGES y S3_SIGNING_ENDPOINT_URL tal como los calcula settings.py con ese entorno."""
    base = {k: v for k, v in os.environ.items() if not k.startswith('S3_')}
    # Sin backend/.env: load_env_file volvería a meter las S3_* que haya allí.
    with mock.patch.dict(os.environ, {**base, **env}, clear=True), mock.patch('pathlib.Path.is_file', return_value=False):
        result = runpy.run_path(str(settings.BASE_DIR / 'config' / 'settings.py'))
    return {'STORAGES': result.get('STORAGES'), 'S3_SIGNING_ENDPOINT_URL': result.get('S3_SIGNING_ENDPOINT_URL')}


# Como en compose: la API sube a minio:9000 y el navegador entra por localhost:9100.
COMPOSE_ENV = {
    'S3_ENDPOINT_URL': 'http://minio:9000',
    'S3_PUBLIC_URL': 'http://localhost:9100/lush-media',
    'S3_SIGNING_ENDPOINT_URL': 'http://localhost:9100',
    'S3_BUCKET': 'lush-media',
    'S3_REGION': 'auto',
    'S3_ACCESS_KEY_ID': 'lush',
    'S3_SECRET_ACCESS_KEY': 'secreto',
}


# Ejecutan settings.py de verdad: un dict escrito en el test no detectaría un cambio allí.
class StorageConfigTests(SimpleTestCase):
    def test_sin_endpoint_usa_disco(self):
        self.assertIsNone(s3_settings()['STORAGES'])
        self.assertIsInstance(storages['default'], FileSystemStorage)

    def test_con_endpoint_usa_s3_con_region_auto_y_firma_v4(self):
        with override_settings(**s3_settings(**COMPOSE_ENV)):
            self.assertIsInstance(storages['default'], S3Storage)
            client = default_storage.connection.meta.client
            self.assertEqual(client.meta.endpoint_url, 'http://minio:9000')
            self.assertEqual(client.meta.region_name, 'auto')
            self.assertEqual(client.meta.config.signature_version, 's3v4')
            self.assertEqual(client.meta.config.s3['addressing_style'], 'path')

    def test_url_publica_usa_s3_public_url(self):
        with override_settings(**s3_settings(**COMPOSE_ENV)):
            self.assertEqual(default_storage.url('fotos/a b.png'), 'http://localhost:9100/lush-media/fotos/a%20b.png')

    def test_url_firmada_usa_el_endpoint_publico(self):
        with override_settings(**s3_settings(**COMPOSE_ENV)):
            url = urlsplit(signed_url('fotos/a.png', expire=60))
        self.assertEqual(url.netloc, 'localhost:9100')
        self.assertEqual(url.path, '/lush-media/fotos/a.png')
        self.assertIn('X-Amz-Algorithm=AWS4-HMAC-SHA256', url.query)
        self.assertIn('%2Fauto%2Fs3%2Faws4_request', url.query)
        self.assertIn('X-Amz-Expires=60', url.query)

    def test_sin_endpoint_de_firma_firma_con_el_endpoint(self):
        # R2: el endpoint de la API S3 ya es público.
        env = {**COMPOSE_ENV, 'S3_ENDPOINT_URL': 'https://cuenta.r2.cloudflarestorage.com'}
        del env['S3_SIGNING_ENDPOINT_URL']
        with override_settings(**s3_settings(**env)):
            self.assertEqual(urlsplit(signed_url('a.png')).netloc, 'cuenta.r2.cloudflarestorage.com')

    def test_firmar_varias_urls_reutiliza_el_cliente(self):
        # F7: antes se creaba un cliente boto3 nuevo (con su sesión) por cada URL, y /api/me
        # firma una por invitación.
        with override_settings(**s3_settings(**COMPOSE_ENV)):
            with mock.patch('common.storage.boto3.client', wraps=boto3.client) as crear_cliente:
                for nombre in ('a.png', 'b.png', 'c.png'):
                    signed_url(nombre)
        self.assertEqual(crear_cliente.call_count, 1)

    def test_en_disco_la_url_firmada_es_la_normal(self):
        self.assertEqual(signed_url('fotos/a.png'), default_storage.url('fotos/a.png'))

    def test_en_disco_check_bucket_no_hace_nada(self):
        check_bucket()


class HealthDeepStorageTests(TestCase):
    # Puerto 1: nadie escucha, la conexión se rechaza al momento.
    def test_bucket_inaccesible_da_503(self):
        env = {**COMPOSE_ENV, 'S3_ENDPOINT_URL': 'http://127.0.0.1:1'}
        with override_settings(**s3_settings(**env)):
            with self.assertLogs('core.views', level='WARNING'):
                response = self.client.get('/health/deep')
        self.assertEqual(response.status_code, 503)
        self.assertEqual(response.json()['checks']['storage'], 'error')
        self.assertNotIn('secreto', response.content.decode())


@skipUnless(MINIO_URL, 'MINIO_URL no definido: tests contra MinIO omitidos')
class MinioTests(TestCase):
    """Contra el MinIO del stack: subida, URL pública y URL firmada de verdad."""

    def setUp(self):
        # Desde el host: el mismo endpoint sirve para subir y para el navegador.
        bucket = os.environ.get('S3_BUCKET', 'lush-media')
        env = {
            'S3_ENDPOINT_URL': MINIO_URL,
            'S3_PUBLIC_URL': f'{MINIO_URL}/{bucket}',
            'S3_BUCKET': bucket,
            'S3_REGION': 'auto',
            'S3_ACCESS_KEY_ID': os.environ.get('MINIO_ROOT_USER', 'lush'),
            'S3_SECRET_ACCESS_KEY': os.environ['MINIO_ROOT_PASSWORD'],
        }
        override = override_settings(**s3_settings(**env))
        override.enable()
        self.addCleanup(override.disable)
        self.name = default_storage.save(f'tests/{uuid.uuid4()}.txt', ContentFile(b'hola'))
        self.addCleanup(default_storage.delete, self.name)

    def get(self, url):
        try:
            with urllib.request.urlopen(url, timeout=5) as response:
                return response.status, response.read()
        except urllib.error.HTTPError as err:
            return err.code, b''

    def test_subida_va_al_bucket(self):
        self.assertIsInstance(storages['default'], S3Storage)
        self.assertTrue(default_storage.exists(self.name))

    def test_url_publica_se_abre_sin_credenciales(self):
        self.assertEqual(self.get(default_storage.url(self.name)), (200, b'hola'))

    def test_url_firmada_se_abre(self):
        self.assertEqual(self.get(signed_url(self.name, expire=60)), (200, b'hola'))

    def test_url_firmada_alterada_se_rechaza(self):
        url = signed_url(self.name, expire=60)
        self.assertEqual(self.get(url[:-4] + ('0000' if not url.endswith('0000') else '1111'))[0], 403)

    def test_check_bucket_ok(self):
        check_bucket()

    def test_health_deep_ok_con_minio(self):
        response = self.client.get('/health/deep')
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()['checks']['storage'], 'ok')
