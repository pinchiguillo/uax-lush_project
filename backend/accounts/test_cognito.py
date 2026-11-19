"""Validación de los JWT de Cognito con un JWKS simulado.

No necesitan cognito-local: se genera una clave RSA en el propio test, se publica como
JWKS y se firman los tokens con ella. El `jwt.PyJWKClient` real se usa con su `fetch_data`
parcheado, para ejercer de verdad su caché y su cooldown sin tocar la red. La prueba contra
cognito-local vive en ``test_cognito_live.py`` y solo corre con el stack levantado.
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
OTHER_KID = "test-key-2"
JWKS_URL = "http://jwks.test/jwks.json"

# Una sola clave RSA para todo el módulo: generarla cuesta y no cambia entre tests.
_private_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
_other_key = rsa.generate_private_key(public_exponent=65537, key_size=2048)


def _jwk(public_key, kid):
    data = json.loads(RSAAlgorithm.to_jwk(public_key))
    data.update(kid=kid, use="sig", alg="RS256")
    return data


JWKS = {"keys": [_jwk(_private_key.public_key(), KID)]}
JWKS_ROTADO = {"keys": [_jwk(_private_key.public_key(), KID), _jwk(_other_key.public_key(), OTHER_KID)]}

COGNITO = {
    "JWKS_URL": JWKS_URL,
    "ISSUER": ISSUER,
    "APP_CLIENT_ID": CLIENT_ID,
}


def make_token(key=_private_key, kid=KID, alg="RS256", headers=None, drop=(), **overrides):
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
    for name in drop:
        claims.pop(name, None)
    if headers is None:
        headers = {"kid": kid}
    return jwt.encode(claims, key, algorithm=alg, headers=headers)


def make_jwks_client(jwks=JWKS):
    """PyJWKClient real con el JWKS servido desde memoria y un contador de descargas.

    `client.calls` cuenta las descargas y `client.serve(nuevo)` simula una rotación o una
    caída (una función que levante PyJWKClientConnectionError).
    """
    client = jwt.PyJWKClient(JWKS_URL, cache_keys=True, timeout=5)
    state = {"jwks": jwks, "calls": 0}

    def fetch():
        state["calls"] += 1
        return state["jwks"]

    client.fetch_data = fetch
    client.calls_state = state
    client.serve = lambda nuevo: state.__setitem__("jwks", nuevo)
    return client


def _fetch_count(client):
    return client.calls_state["calls"]


@override_settings(COGNITO=COGNITO)
class ValidateTokenTests(SimpleTestCase):
    def validate(self, token, client=None):
        return cognito.validate_token(token, jwks_client=client or make_jwks_client())

    def test_a_valid_access_token_passes(self):
        self.assertEqual(self.validate(make_token())["sub"], "sub-1")

    def test_a_valid_id_token_passes(self):
        claims = self.validate(make_token(token_use="id", aud=CLIENT_ID))
        self.assertEqual(claims["token_use"], "id")

    def test_a_small_clock_skew_is_tolerated(self):
        # iat 25 s en el futuro: dentro del leeway, no debe dar 401 intermitente.
        self.assertEqual(self.validate(make_token(iat=int(time.time()) + 25))["sub"], "sub-1")

    def test_an_expired_token_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "expired"):
            self.validate(make_token(exp=int(time.time()) - 60))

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
            self.validate(make_token(key=_other_key))

    def test_an_unknown_kid_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "Signing key not found"):
            self.validate(make_token(kid="ghost"))

    def test_a_malformed_token_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "malformed"):
            self.validate("not-a-jwt")

    def test_a_token_without_a_kid_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "key id"):
            self.validate(make_token(headers={}))

    # --- Regresión: algoritmos y claims obligatorias (hoy se rechazan; que siga siendo así) ---

    def test_alg_none_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "not valid"):
            self.validate(make_token(key=None, alg="none"))

    def test_an_hs256_token_is_rejected(self):
        # Confusión de algoritmo: aunque venga firmado HS256, solo se acepta RS256.
        with self.assertRaisesMessage(cognito.CognitoError, "not valid"):
            self.validate(make_token(key="a-shared-secret-of-enough-length-32", alg="HS256"))

    def test_a_token_without_exp_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "not valid"):
            self.validate(make_token(drop=["exp"]))

    def test_a_token_without_sub_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "not valid"):
            self.validate(make_token(drop=["sub"]))

    def test_a_token_without_token_use_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "token_use"):
            self.validate(make_token(drop=["token_use"]))


@override_settings(COGNITO=COGNITO)
class JwksClientTests(SimpleTestCase):
    def test_many_unknown_kids_cause_very_few_downloads(self):
        # Un kid inventado no debe disparar una descarga por petición: el cooldown lo frena.
        client = make_jwks_client()
        for i in range(10):
            with self.assertRaises(cognito.CognitoError):
                cognito.validate_token(make_token(kid=f"ghost-{i}"), jwks_client=client)
        self.assertLessEqual(_fetch_count(client), 2)

    def test_a_rotated_key_is_accepted_after_a_reload(self):
        client = make_jwks_client()
        # Primero un token con la clave conocida (carga y cachea el JWKS).
        self.assertEqual(cognito.validate_token(make_token(), jwks_client=client)["sub"], "sub-1")
        # Cognito rota: aparece una clave nueva. Un token firmado con ella se acepta tras recargar.
        client.serve(JWKS_ROTADO)
        token = make_token(key=_other_key, kid=OTHER_KID)
        self.assertEqual(cognito.validate_token(token, jwks_client=client)["sub"], "sub-1")

    def test_a_cached_key_survives_a_jwks_outage(self):
        client = make_jwks_client()
        cognito.validate_token(make_token(), jwks_client=client)  # cachea la clave del kid

        def caido():
            raise jwt.PyJWKClientConnectionError("JWKS no disponible")

        client.fetch_data = caido
        # El kid ya conocido se sigue validando sin tocar la red.
        self.assertEqual(cognito.validate_token(make_token(), jwks_client=client)["sub"], "sub-1")

    def test_a_jwks_outage_for_an_unknown_kid_is_unavailable_not_invalid(self):
        client = make_jwks_client()

        def caido():
            raise jwt.PyJWKClientConnectionError("JWKS no disponible")

        client.fetch_data = caido
        with self.assertRaises(cognito.CognitoUnavailable):
            cognito.validate_token(make_token(), jwks_client=client)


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

    def test_colliding_usernames_and_suffixes_still_link_distinct_users(self):
        # Mismo nombre y mismo sub[:8]: el primer sufijo también choca, así que hace falta
        # reintentar. Antes esto daba un 500 al buscar una identidad inexistente.
        subs = ["sameprefix-a", "sameprefix-b", "sameprefix-c"]
        users = [cognito.get_or_link_user({"iss": ISSUER, "sub": s, "username": "ana"}) for s in subs]
        self.assertEqual(len({u.pk for u in users}), 3)
        self.assertEqual(len({u.username for u in users}), 3)
        self.assertEqual(CognitoIdentity.objects.count(), 3)


@override_settings(COGNITO=COGNITO)
class BearerApiTests(APITestCase):
    """De punta a punta por la API: la cabecera Authorization: Bearer y el 401 con su formato."""

    def setUp(self):
        cognito.set_jwks_client(make_jwks_client())

    def tearDown(self):
        cognito.set_jwks_client(None)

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

    def test_a_jwks_outage_answers_503_not_401(self):
        def caido():
            raise jwt.PyJWKClientConnectionError("JWKS no disponible")

        client = make_jwks_client()
        client.fetch_data = caido
        cognito.set_jwks_client(client)
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {make_token()}")
        self.assertEqual(self.client.get("/api/categories").status_code, 503)

    def test_health_ignores_a_bearer_token(self):
        # Público y sin autenticación: un Bearer caducado o inválido no debe dar 401 aquí.
        self.client.credentials(HTTP_AUTHORIZATION="Bearer garbage")
        self.assertEqual(self.client.get("/health").status_code, 200)

    def test_version_with_a_valid_bearer_creates_no_user(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {make_token()}")
        self.assertEqual(self.client.get("/version").status_code, 200)
        self.assertEqual(User.objects.count(), 0)
