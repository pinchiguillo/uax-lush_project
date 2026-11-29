"""Validación de los JWT de Cognito con un JWKS simulado.

No necesitan cognito-local: se genera una clave RSA en el propio test, se publica como
JWKS y se firman los tokens con ella. El cliente real (`cognito.build_jwks_client()`) corre
entero contra una red simulada, para ejercer de verdad su caché, su cooldown y su backoff.
La prueba contra cognito-local vive en ``test_cognito_live.py`` y la lanza ``make tests``.
"""
import io
import json
import time
import types
from unittest import mock
from urllib.error import URLError

import jwt
from cryptography.hazmat.primitives.asymmetric import rsa
from django.test import SimpleTestCase, TestCase, override_settings
from jwt import api_jwk, jwk_set_cache, jwks_client
from jwt.algorithms import RSAAlgorithm
from rest_framework.test import APIClient, APITestCase

from accounts import cognito
from accounts.models import CognitoIdentity, User
from common.testing import make_member, make_organization, make_user
from organizations.models import OrgRole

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


class FakeJwksServer:
    """Hace de red para `fetch_data`: sirve `body` (un dict, bytes o una excepción) y cuenta.

    Se sustituye la red y no `fetch_data`, así que el cliente real (caché, cooldown y backoff)
    corre entero.
    """

    def __init__(self):
        self.body = JWKS
        self.calls = 0

    def open(self, request, timeout=None):
        self.calls += 1
        if isinstance(self.body, Exception):
            raise self.body
        return io.BytesIO(self.body if isinstance(self.body, bytes) else json.dumps(self.body).encode())


class FakeJwksMixin:
    """JWKS falso y reloj propio para el cliente: el cooldown (30 s) y la caché (300 s) se
    recorren moviendo `self.now`, sin esperar. Solo se cambia el reloj de PyJWT y de cognito.
    """

    def setUp(self):
        super().setUp()
        self.jwks = FakeJwksServer()
        self.now = 1000.0
        clock = types.SimpleNamespace(monotonic=lambda: self.now)
        patchers = [mock.patch("urllib.request.build_opener", return_value=self.jwks)]
        patchers += [mock.patch.object(module, "time", clock) for module in (jwks_client, jwk_set_cache, api_jwk, cognito)]
        for patcher in patchers:
            patcher.start()
            self.addCleanup(patcher.stop)
        self.jwks_client = cognito.build_jwks_client()

    def validate(self, token):
        return cognito.validate_token(token, jwks_client=self.jwks_client)


@override_settings(COGNITO=COGNITO)
class ValidateTokenTests(FakeJwksMixin, SimpleTestCase):

    def test_a_valid_access_token_passes(self):
        self.assertEqual(self.validate(make_token())["sub"], "sub-1")

    def test_a_valid_id_token_passes(self):
        claims = self.validate(make_token(token_use="id", aud=CLIENT_ID))
        self.assertEqual(claims["token_use"], "id")

    def test_a_small_clock_skew_is_tolerated(self):
        # iat 25 s en el futuro: dentro del leeway, no debe dar 401 intermitente.
        self.assertEqual(self.validate(make_token(iat=int(time.time()) + 25))["sub"], "sub-1")

    def test_an_expired_token_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "caducado"):
            self.validate(make_token(exp=int(time.time()) - 60))

    def test_a_token_from_another_issuer_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "otro emisor"):
            self.validate(make_token(iss="https://evil.test/pool"))

    def test_an_access_token_for_another_client_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "otro cliente"):
            self.validate(make_token(client_id="another"))

    def test_an_id_token_for_another_client_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "otro cliente"):
            self.validate(make_token(token_use="id", aud="another"))

    def test_an_unexpected_token_use_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "token_use"):
            self.validate(make_token(token_use="refresh"))

    def test_a_bad_signature_is_rejected(self):
        # Firmado con otra clave pero con el mismo kid: la firma no cuadra con el JWKS.
        with self.assertRaisesMessage(cognito.CognitoError, "no es válido"):
            self.validate(make_token(key=_other_key))

    def test_an_unknown_kid_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "No se ha encontrado la clave"):
            self.validate(make_token(kid="ghost"))

    def test_a_malformed_token_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "mal formado"):
            self.validate("not-a-jwt")

    def test_a_token_without_a_kid_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "identificador de clave"):
            self.validate(make_token(headers={}))

    # --- Regresión: algoritmos y claims obligatorias (hoy se rechazan; que siga siendo así) ---

    def test_alg_none_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "no es válido"):
            self.validate(make_token(key=None, alg="none"))

    def test_an_hs256_token_is_rejected(self):
        # Confusión de algoritmo: aunque venga firmado HS256, solo se acepta RS256.
        with self.assertRaisesMessage(cognito.CognitoError, "no es válido"):
            self.validate(make_token(key="a-shared-secret-of-enough-length-32", alg="HS256"))

    def test_a_token_without_exp_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "no es válido"):
            self.validate(make_token(drop=["exp"]))

    def test_a_token_without_sub_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "no es válido"):
            self.validate(make_token(drop=["sub"]))

    def test_a_token_without_token_use_is_rejected(self):
        with self.assertRaisesMessage(cognito.CognitoError, "token_use"):
            self.validate(make_token(drop=["token_use"]))


@override_settings(COGNITO=COGNITO)
class JwksClientTests(FakeJwksMixin, SimpleTestCase):
    def test_many_unknown_kids_cause_a_single_download(self):
        # Un kid inventado no debe disparar una descarga por petición: el cooldown lo frena.
        for i in range(10):
            with self.assertRaises(cognito.CognitoError):
                self.validate(make_token(kid=f"ghost-{i}"))
        self.assertEqual(self.jwks.calls, 1)

    def test_a_rotated_key_is_accepted_once_the_cooldown_ends(self):
        self.assertEqual(self.validate(make_token())["sub"], "sub-1")  # carga y cachea el JWKS
        # Cognito rota: aparece una clave nueva. Dentro del cooldown no se recarga (la
        # contrapartida aceptada: hasta 30 s de retraso); pasado, se recarga y se acepta.
        self.jwks.body = JWKS_ROTADO
        token = make_token(key=_other_key, kid=OTHER_KID)
        with self.assertRaisesMessage(cognito.CognitoError, "No se ha encontrado la clave"):
            self.validate(token)
        self.now += 31
        self.assertEqual(self.validate(token)["sub"], "sub-1")
        self.assertEqual(self.jwks.calls, 2)

    def test_a_cached_key_survives_a_jwks_outage_after_the_cache_expires(self):
        self.validate(make_token())  # cachea la clave del kid
        self.jwks.body = URLError("JWKS no disponible")
        self.now += 301  # caduca el JWKS cacheado (lifespan de 300 s)
        # El kid ya conocido se sigue validando sin tocar la red.
        self.assertEqual(self.validate(make_token())["sub"], "sub-1")
        self.assertEqual(self.jwks.calls, 1)

    def test_a_jwks_outage_for_an_unknown_kid_is_unavailable_not_invalid(self):
        self.jwks.body = URLError("JWKS no disponible")
        with self.assertRaises(cognito.CognitoUnavailable):
            self.validate(make_token())

    def test_after_a_failure_the_jwks_is_not_retried_for_a_while(self):
        # Con el JWKS caído y la caché caducada, cada kid inventado iría a la red (hasta el
        # timeout) y ocuparía un worker. Tras un fallo no se reintenta durante 5 s.
        self.validate(make_token())
        self.jwks.body = URLError("JWKS no disponible")
        self.now += 301
        for i in range(10):
            with self.assertRaises(cognito.CognitoUnavailable):
                self.validate(make_token(kid=f"ghost-{i}"))
        self.assertEqual(self.jwks.calls, 2)
        # Pasada la espera vuelve a intentarlo, y si el JWKS ha vuelto, funciona (con un kid que
        # no está en la caché de claves, para que tenga que ir a la red).
        self.jwks.body = JWKS_ROTADO
        self.now += 6
        self.assertEqual(self.validate(make_token(key=_other_key, kid=OTHER_KID))["sub"], "sub-1")
        self.assertEqual(self.jwks.calls, 3)

    def test_a_jwks_that_is_not_usable_is_unavailable_not_a_500(self):
        # 200 pero sin claves, con HTML de un proxy o con algo que no es un objeto JSON.
        for body in ({"keys": []}, b"<html>Bad gateway</html>", b"[]"):
            with self.subTest(body=body):
                self.jwks.body = body
                self.jwks_client = cognito.build_jwks_client()
                with self.assertRaises(cognito.CognitoUnavailable):
                    self.validate(make_token())

    def test_a_jwks_url_without_scheme_is_unavailable_not_a_500(self):
        # En DEBUG se arranca sin COGNITO_*; sin DEBUG settings.py lo impide al arrancar.
        cognito.set_jwks_client(None)
        self.addCleanup(cognito.set_jwks_client, None)
        for url in ("", "cognito-idp.eu-west-1.amazonaws.com/pool/.well-known/jwks.json"):
            with self.subTest(url=url), override_settings(COGNITO={**COGNITO, "JWKS_URL": url}):
                with self.assertRaises(cognito.CognitoUnavailable):
                    cognito.validate_token(make_token())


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

    def test_a_verified_email_and_the_names_are_saved_on_every_authentication(self):
        claims = {"iss": ISSUER, "sub": "abc", "username": "ana", "email": "ana@lush.test",
                  "email_verified": "True", "given_name": "Ana", "family_name": "Pérez"}
        user = cognito.get_or_link_user(claims)
        user.refresh_from_db()
        self.assertEqual((user.email, user.first_name, user.last_name), ("ana@lush.test", "Ana", "Pérez"))
        # Un correo nuevo en una autenticación posterior lo actualiza, y solo guarda lo que cambia.
        with self.assertNumQueries(2):  # busca la identidad y guarda el correo
            cognito.get_or_link_user({**claims, "email": "ana2@lush.test", "email_verified": True})
        user.refresh_from_db()
        self.assertEqual(user.email, "ana2@lush.test")

    def test_a_name_saved_by_the_user_survives_the_next_authentication(self):
        claims = {"iss": ISSUER, "sub": "abc", "username": "ana", "given_name": "Ana", "family_name": "Pérez"}
        user = cognito.get_or_link_user(claims)
        user.first_name = "Anita"
        user.save()
        cognito.get_or_link_user({**claims, "given_name": "Otra"})
        user.refresh_from_db()
        self.assertEqual((user.first_name, user.last_name), ("Anita", "Pérez"))

    def test_an_unverified_email_is_never_saved(self):
        for verified in (False, "false", None):
            with self.subTest(verified=verified):
                claims = {"iss": ISSUER, "sub": f"s-{verified}", "username": f"u{verified}", "email": "x@lush.test"}
                if verified is not None:
                    claims["email_verified"] = verified
                self.assertEqual(cognito.get_or_link_user(claims).email, "")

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
class BearerApiTests(FakeJwksMixin, APITestCase):
    """De punta a punta por la API: la cabecera Authorization: Bearer y el 401 con su formato."""

    def setUp(self):
        super().setUp()
        cognito.set_jwks_client(self.jwks_client)
        self.addCleanup(cognito.set_jwks_client, None)
        self.org = make_organization()

    def link_member(self):
        # El usuario del token ya existe y es miembro, para que la API acepte la cabecera de organización.
        user = make_user("sub-1")
        CognitoIdentity.objects.create(user=user, issuer=ISSUER, sub="sub-1")
        make_member(user, self.org, OrgRole.ADMINISTRATOR)

    def test_without_a_token_the_api_answers_401(self):
        response = self.client.get("/api/categories")
        self.assertEqual(response.status_code, 401)
        self.assertEqual(set(response.json()), {"detail"})
        self.assertTrue(response["WWW-Authenticate"].startswith("Bearer"))

    def test_an_invalid_token_answers_401_with_the_error_format(self):
        self.client.credentials(HTTP_AUTHORIZATION="Bearer garbage")
        response = self.client.get("/api/categories")
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"detail": "El token está mal formado."})
        self.assertTrue(response["WWW-Authenticate"].startswith("Bearer"))

    def test_a_valid_token_is_accepted_and_links_the_user(self):
        self.link_member()
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {make_token()}", HTTP_X_ORGANIZATION=str(self.org.uuid))
        self.assertEqual(self.client.get("/api/categories").status_code, 200)
        self.assertEqual(CognitoIdentity.objects.filter(issuer=ISSUER, sub="sub-1").count(), 1)

    def test_a_write_with_a_bearer_token_needs_no_csrf(self):
        # Sin SessionAuthentication no hay CSRF: la escritura funciona aun exigiéndolo el cliente.
        client = APIClient(enforce_csrf_checks=True)
        self.link_member()
        client.credentials(HTTP_AUTHORIZATION=f"Bearer {make_token()}", HTTP_X_ORGANIZATION=str(self.org.uuid))
        response = client.post("/api/categories", {"name": "Drinks"}, format="json")
        self.assertEqual(response.status_code, 201, response.content)

    def test_a_jwks_outage_answers_503_not_401(self):
        self.jwks.body = URLError("JWKS no disponible")
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {make_token()}")
        response = self.client.get("/api/categories")
        self.assertEqual(response.status_code, 503)
        self.assertEqual(set(response.json()), {"detail"})

    def test_an_inactive_user_answers_401(self):
        user = cognito.get_or_link_user({"iss": ISSUER, "sub": "sub-1", "username": "ana"})
        user.is_active = False
        user.save(update_fields=["is_active"])
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {make_token()}")
        response = self.client.get("/api/categories")
        self.assertEqual(response.status_code, 401)
        self.assertEqual(response.json(), {"detail": "El usuario está inactivo."})

    def test_health_ignores_a_bearer_token(self):
        # Público y sin autenticación: un Bearer caducado o inválido no debe dar 401 aquí.
        self.client.credentials(HTTP_AUTHORIZATION="Bearer garbage")
        self.assertEqual(self.client.get("/health").status_code, 200)

    def test_version_with_a_valid_bearer_creates_no_user(self):
        self.client.credentials(HTTP_AUTHORIZATION=f"Bearer {make_token()}")
        self.assertEqual(self.client.get("/version").status_code, 200)
        self.assertEqual(User.objects.count(), 0)
