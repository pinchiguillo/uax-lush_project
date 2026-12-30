"""Tests de conexión contra el servidor desplegado, lanzados desde local (#142).

Sin REMOTE_URL se omiten, como los smoke tests con SMOKE_URL. Se lanzan con
`make remote-tests REMOTE_URL=https://...` (ver el README). El test con token necesita además
un usuario del entorno (el del seed) por variables de entorno, nunca en el repo:
REMOTE_COGNITO_ENDPOINT, REMOTE_COGNITO_CLIENT_ID, REMOTE_TEST_USERNAME y REMOTE_TEST_PASSWORD.
"""
import json
import os
import urllib.error
import urllib.request
from unittest import skipUnless

from django.test import SimpleTestCase

REMOTE_URL = os.environ.get('REMOTE_URL', '').rstrip('/')
COGNITO_ENDPOINT = os.environ.get('REMOTE_COGNITO_ENDPOINT', '').rstrip('/')
CLIENT_ID = os.environ.get('REMOTE_COGNITO_CLIENT_ID')
USERNAME = os.environ.get('REMOTE_TEST_USERNAME')
PASSWORD = os.environ.get('REMOTE_TEST_PASSWORD')


# Cloudflare bloquea (403) el User-Agent por defecto de urllib.
USER_AGENT = 'lush-remote-tests/1.0'


def get(path, token=None):
    headers = {'User-Agent': USER_AGENT}
    if token:
        headers['Authorization'] = f'Bearer {token}'
    request = urllib.request.Request(f'{REMOTE_URL}{path}', headers=headers)
    try:
        with urllib.request.urlopen(request, timeout=10) as response:
            return response.status, json.loads(response.read())
    except urllib.error.HTTPError as error:
        return error.code, None


def access_token():
    body = json.dumps({
        'AuthFlow': 'USER_PASSWORD_AUTH',
        'ClientId': CLIENT_ID,
        'AuthParameters': {'USERNAME': USERNAME, 'PASSWORD': PASSWORD},
    }).encode()
    request = urllib.request.Request(f'{COGNITO_ENDPOINT}/', data=body, headers={
        'Content-Type': 'application/x-amz-json-1.1',
        'X-Amz-Target': 'AWSCognitoIdentityProviderService.InitiateAuth',
    })
    with urllib.request.urlopen(request, timeout=10) as response:
        return json.load(response)['AuthenticationResult']['AccessToken']


@skipUnless(REMOTE_URL, 'REMOTE_URL no definido: tests contra el servidor omitidos')
class RemoteServerTests(SimpleTestCase):
    def test_health(self):
        self.assertEqual(get('/health'), (200, {'status': 'ok'}))

    def test_version(self):
        status, body = get('/version')
        self.assertEqual(status, 200)
        self.assertIn('version', body)

    def test_health_deep_llega_a_base_de_datos_cache_y_almacenamiento(self):
        status, body = get('/health/deep')
        self.assertEqual(status, 200, body)
        self.assertEqual(body['checks'], {'database': 'ok', 'cache': 'ok', 'storage': 'ok'})

    def test_endpoint_autenticado_sin_token_da_401(self):
        self.assertEqual(get('/api/me')[0], 401)

    @skipUnless(COGNITO_ENDPOINT and CLIENT_ID and USERNAME and PASSWORD,
                'Sin usuario de prueba (REMOTE_COGNITO_* y REMOTE_TEST_*): test con token omitido')
    def test_endpoint_autenticado_con_token_real(self):
        status, body = get('/api/me', access_token())
        self.assertEqual(status, 200, body)
        # El access token no trae el correo: basta con que la API reconozca al usuario.
        self.assertIn('uuid', body)
