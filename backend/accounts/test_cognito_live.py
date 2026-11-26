"""Prueba de integración contra cognito-local (el stack de desarrollo).

Comprueba el riesgo que no cubre test_cognito.py: que el `iss` y el `client_id` configurados
(COGNITO_*) coincidan con lo que emite cognito-local de verdad. Pide un access token real y
lo valida con el mismo código que la API.

Solo corre dentro del contenedor de la API, donde están las COGNITO_* y cognito-local es
alcanzable: make tests lo lanza ahí al final. A mano, con el stack levantado:
docker compose -f infrastructure/compose.yml exec api python manage.py test accounts.test_cognito_live
Fuera de ese contenedor (p. ej. en la etapa test de la imagen) se omite.
"""
import json
import os
import urllib.request
from unittest import skipUnless

from django.test import SimpleTestCase, TestCase

from accounts import cognito, cognito_admin
from accounts.models import CognitoIdentity
from common.testing import make_user

# Lo inyecta infrastructure/compose.yml; fuera del contenedor no está y el test se omite.
ENDPOINT = os.environ.get('COGNITO_ENDPOINT_URL')
USERNAME = os.environ.get('COGNITO_TEST_USERNAME', 'claude@lush.test')
PASSWORD = os.environ.get('COGNITO_TEST_PASSWORD', 'claude@1')


def _access_token():
    body = json.dumps({
        'AuthFlow': 'USER_PASSWORD_AUTH',
        'ClientId': os.environ['COGNITO_APP_CLIENT_ID'],
        'AuthParameters': {'USERNAME': USERNAME, 'PASSWORD': PASSWORD},
    }).encode()
    request = urllib.request.Request(
        f'{ENDPOINT}/',
        data=body,
        headers={
            'Content-Type': 'application/x-amz-json-1.1',
            'X-Amz-Target': 'AWSCognitoIdentityProviderService.InitiateAuth',
        },
    )
    with urllib.request.urlopen(request, timeout=5) as response:
        return json.load(response)['AuthenticationResult']['AccessToken']


@skipUnless(ENDPOINT, 'COGNITO_ENDPOINT_URL no definido: prueba contra cognito-local omitida')
class CognitoLiveTests(SimpleTestCase):
    def test_un_access_token_real_de_cognito_local_se_valida(self):
        # Cliente nuevo construido de settings.COGNITO: descarga el JWKS real de cognito-local.
        claims = cognito.validate_token(_access_token(), jwks_client=cognito.build_jwks_client())
        self.assertEqual(claims['iss'], os.environ['COGNITO_ISSUER'])
        self.assertEqual(claims['token_use'], 'access')


@skipUnless(ENDPOINT, 'COGNITO_ENDPOINT_URL no definido: prueba contra cognito-local omitida')
class CognitoAdminLiveTests(TestCase):
    """Las acciones Admin* del backoffice llegan al pool con el sub como Username."""

    def test_disable_and_enable_reach_the_seeded_user_and_leave_it_enabled(self):
        claims = cognito.validate_token(_access_token(), jwks_client=cognito.build_jwks_client())
        user = make_user()
        CognitoIdentity.objects.create(user=user, issuer=claims['iss'], sub=claims['sub'])
        try:
            cognito_admin.call('admin_disable_user', user)
            self.assertFalse(cognito_admin.call('admin_get_user', user)['Enabled'])
        finally:
            # El usuario sembrado lo usan las demás pruebas: se deja siempre habilitado.
            cognito_admin.call('admin_enable_user', user)
        self.assertTrue(cognito_admin.call('admin_get_user', user)['Enabled'])
