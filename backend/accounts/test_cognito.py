"""Validación de los JWT de Cognito con un JWKS simulado.

No necesitan cognito-local: se genera una clave RSA en el propio test, se publica como
JWKS y se firman los tokens con ella. La prueba contra cognito-local vive en
``test_cognito_live.py`` y solo corre con el stack levantado.
"""
import json
import time

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from django.test import SimpleTestCase, TestCase, override_settings
from jwt.algorithms import RSAAlgorithm
from rest_framework.test import APIClient, APITestCase

from accounts import cognito
from accounts.models import CognitoIdentity, User

ISSUER = "https://cognito.test/local_lush"
CLIENT_ID = "test-client-123"
KID = "test-key-1"

# Una sola clave RSA para todo el módulo: generarla cuesta y no cambia entre tests.
_private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _jwk(public_key, kid):
    data = json.loads(RSAAlgorithm.to_jwk(public_key))
    data.update(kid=kid, use="sig", alg="RS256")
    return data


JWKS = {"keys": [_jwk(_private_key.public_key(), KID)]}

COGNITO = {
    "JWKS_URL": "http://jwks.test/jwks.json",
    "ISSUER": ISSUER,
    "APP_CLIENT_ID": CLIENT_ID,
    "JWKS_CACHE_TTL": 3600,
}


def make_token(private_key=_private_key, kid=KID, headers=None, **overrides):
    now = int(time.time())
    claims = {
        "iss": ISSUER,
        "sub": "sub-1",
        "token_use": "access",
        "client_id": CLIENT_ID,
        "iat": now - 10,
        "exp": now + 3600,
        "username": "ana",
    }
    claims.update(overrides)
    if headers is None:
        headers = {"kid": kid}
    return jwt.encode(claims, private_key, algorithm="RS256", headers=headers)


def make_cache(jwks=JWKS, ttl=3600, clock=time.monotonic):
    calls = []

    def fetch(url):
        calls.append(url)
        return jwks

    cache = cognito.JwksCache("http://jwks.test/jwks.json", ttl, fetch=fetch, clock=clock)
    cache.calls = calls
    return cache


class JwksCacheTests(SimpleTestCase):
    def test_it_caches_the_jwks_between_lookups(self):
        cache = make_cache()
        cache.get_key(KID)
        cache.get_key(KID)
        self.assertEqual(len(cache.calls), 1)

    def test_it_reloads_once_on_an_unknown_kid(self):
        cache = make_cache()
        cache.get_key(KID)
        with self.assertRaises(cognito.CognitoError):
            cache.get_key("ghost")
        self.assertEqual(len(cache.calls), 2)

    def test_it_reloads_when_the_ttl_expires(self):
        now = [0.0]
        cache = make_cache(ttl=100, clock=lambda: now[0])
        cache.get_key(KID)
        now[0] = 50
        cache.get_key(KID)  # todavía fresco: no recarga
        now[0] = 200
        cache.get_key(KID)  # caducado: recarga
        self.assertEqual(len(cache.calls), 2)


@override_settings(COGNITO=COGNITO)
class ValidateTokenTests(SimpleTestCase):
    def validate(self, token):
        return cognito.validate_token(token, cache=make_cache())

    def test_a_valid_access_token_passes(self):
        self.assertEqual(self.validate(make_token())["sub"], "sub-1")

    def test_a_valid_id_token_passes(self):
        claims = self.validate(make_token(token_use="id", aud=CLIENT_ID))
        self.assertEqual(claims["token_use"], "id")

    def test_an_expired_token_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "expired"):
            self.validate(make_token(exp=int(time.time()) - 5))

    def test_a_token_from_another_issuer_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "issuer"):
            self.validate(make_token(iss="https://evil.test/pool"))

    def test_an_access_token_for_another_client_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "app client"):
            self.validate(make_token(client_id="another"))

    def test_an_id_token_for_another_client_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "app client"):
            self.validate(make_token(token_use="id", aud="another"))

    def test_an_unexpected_token_use_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "token_use"):
            self.validate(make_token(token_use="refresh"))

    def test_a_bad_signature_is_rejected(self):
        # Firmado con otra clave pero con el mismo kid: la firma no cuadra con el JWKS.
        with self.assertRaisesMessage(cognito.CognitoError, "not valid"):
            self.validate(make_token(private_key=_other_key))

    def test_an_unknown_kid_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "Signing key not found"):
            self.validate(make_token(kid="ghost"))

    def test_a_malformed_token_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "malformed"):
            self.validate("not-a-jwt")

    def test_a_token_without_a_kid_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "key id"):
            self.validate(make_token(headers={}))


@override_settings(COGNITO=COGNITO)
class LinkUserTests(TestCase):
    def test_the_first_token_creates_a_user_and_links_the_identity(self):
        user = cognito.get_or_link_user({"iss": ISSUER, "sub": "abc", "username": "ana"})
        self.assertEqual(User.objects.count(), 1)
        self.assertFalse(user.has_usable_password())
        identity = CognitoIdentity.objects.get()
        self.assertEqual((identity.issuer, identity.sub, identity.user_id), (ISSUER, "abc", user.pk))

    def test_the_same_identity_reuses_the_user(self):
        claims = {"iss": ISSUER, "sub": "abc", "username": "ana"}
        first = cognito.get_or_link_user(claims)
        second = cognito.get_or_link_user(claims)
        self.assertEqual(first.pk, second.pk)
        self.assertEqual(User.objects.count(), 1)
        self.assertEqual(CognitoIdentity.objects.count(), 1)

    def test_the_same_sub_in_another_issuer_is_another_user(self):
        a = cognito.get_or_link_user({"iss": ISSUER, "sub": "abc", "username": "ana"})
        b = cognito.get_or_link_user({"iss": "https://other.test/pool", "sub": "abc", "username": "ana2"})
        self.assertNotEqual(a.pk, b.pk)
        self.assertEqual(User.objects.count(), 2)

    def test_it_never_links_by_email(self):
        a = cognito.get_or_link_user({"iss": ISSUER, "sub": "s1", "email": "same@lush.test", "username": "u1"})
        b = cognito.get_or_link_user({"iss": ISSUER, "sub": "s2", "email": "same@lush.test", "username": "u2"})
        self.assertNotEqual(a.pk, b.pk)
        self.assertEqual(User.objects.count(), 2)

    def test_a_username_collision_still_links_a_distinct_user(self):
        cognito.get_or_link_user({"iss": ISSUER, "sub": "sub-one-1111", "username": "ana"})
        other = cognito.get_or_link_user({"iss": ISSUER, "sub": "sub-two-2222", "username": "ana"})
        self.assertEqual(User.objects.count(), 2)
        self.assertNotEqual(other.username, "ana")


@override_settings(COGNITO=COGNITO)
class BearerApiTests(APITestCase):
    """De punta a punta por la API: la cabecera Authorization: Bearer y el 401 con su formato."""

    def setUp(self):
        cognito.set_cache(make_cache())

    def tearDown(self):
        cognito.set_cache(None)

    def test_without_a_token_the_api_answers_401(self):
        response = self.client.get("/api/categories")
        self.assertEqual(response.status_code, 401)
        self.assertEqual(set(response.json()), {"detail"})
        self.assertTrue(response["WWW-Authenticate"].startswith("Bearer"))

    def test_an_invalid_token_answers_401_with_the_error_format(self):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer garbage")
        response = self.client.get("/api/categories")
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"detail": "The token is malformed."})
        self.assertTrue(response["WWW-Authenticate"].startswith("Bearer"))

    def test_a_valid_token_is_accepted_and_links_the_user(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {make_token()}")
        self.assertEqual(self.client.get("/api/categories").status_code, 200)
        self.assertEqual(CognitoIdentity.objects.filter(issuer=ISSUER, sub="sub-1").count(), 1)

    def test_a_write_with_a_bearer_token_needs_no_csrf(self):
        # Sin SessionAuthentication no hay CSRF: la escritura funciona aun exigiéndolo el cliente.
        client = APIClient(enforce_csrf_checks=True)
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {make_token()}")
        response = client.post("/api/categories", {"name": "Drinks"}, format="json")
        self.assertEqual(response.status_code, 201, response.content)
