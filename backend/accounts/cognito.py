"""Validación de los JWT de Cognito y enlace con los usuarios.

La API acepta el token de Cognito directamente (Bearer, ADR-011). Aquí está todo lo que
no depende de HTTP: descargar y cachear el JWKS, verificar la firma y las claims, y
enlazar la identidad (issuer + sub) con un `accounts.User`. La capa HTTP vive en
``authentication.py``.
"""
from __future__ import annotations

import json
import threading
import time
import urllib.request

import jwt
from django.conf import settings
from django.db import IntegrityError, transaction
from jwt.algorithms import RSAAlgorithm

from .models import CognitoIdentity, User


class CognitoError(Exception):
    """Un token que no pasa la validación. El mensaje es claro y sale tal cual en el 401."""


# El cliente de la app va en `client_id` en el access token y en `aud` en el id token;
# así que el claim a comprobar depende del `token_use`. Cualquier otro valor se rechaza.
_CLIENT_CLAIM = {"access": "client_id", "id": "aud"}


def _fetch_jwks(url: str) -> dict:
    # urllib del stdlib: no hace falta `requests` solo para un GET del JWKS.
    try:
        with urllib.request.urlopen(url, timeout=5) as response:
            return json.loads(response.read())
    except (OSError, ValueError) as error:
        raise CognitoError("Unable to load the Cognito signing keys.") from error


class JwksCache:
    """Cachea el JWKS en memoria y lo recarga si llega un `kid` que no conoce o si caduca.

    Una instancia por proceso: el JWKS es pequeño y público, así que no merece un almacén
    compartido. `fetch` y `clock` se inyectan en los tests.
    """

    def __init__(self, url: str, ttl: int, fetch=_fetch_jwks, clock=time.monotonic):
        self._url = url
        self._ttl = ttl
        self._fetch = fetch
        self._clock = clock
        self._lock = threading.Lock()
        self._keys: dict[str, object] = {}
        self._loaded_at = 0.0

    def get_key(self, kid: str):
        with self._lock:
            fresh = self._keys and (self._clock() - self._loaded_at) < self._ttl
            if kid in self._keys and fresh:
                return self._keys[kid]
            # `kid` desconocido o caché caducada: se recarga una vez y se vuelve a mirar.
            self._reload()
            if kid not in self._keys:
                raise CognitoError("Signing key not found for the token.")
            return self._keys[kid]

    def _reload(self):
        jwks = self._fetch(self._url)
        keys = {}
        for key in jwks.get("keys", []):
            kid = key.get("kid")
            if kid:
                keys[kid] = RSAAlgorithm.from_jwk(json.dumps(key))
        self._keys = keys
        self._loaded_at = self._clock()


_cache: JwksCache | None = None
_cache_lock = threading.Lock()


def _get_cache() -> JwksCache:
    global _cache
    with _cache_lock:
        if _cache is None:
            conf = settings.COGNITO
            _cache = JwksCache(conf["JWKS_URL"], conf["JWKS_CACHE_TTL"])
        return _cache


def set_cache(cache: JwksCache | None):
    """Instala (o olvida, con None) la caché del proceso. Lo usan los tests."""
    global _cache
    with _cache_lock:
        _cache = cache


def validate_token(token: str, cache: JwksCache | None = None) -> dict:
    """Devuelve las claims de un token válido o levanta CognitoError con un motivo claro."""
    conf = settings.COGNITO
    cache = cache or _get_cache()
    try:
        kid = jwt.get_unverified_header(token).get("kid")
    except jwt.InvalidTokenError as error:
        raise CognitoError("The token is malformed.") from error
    if not kid:
        raise CognitoError("The token has no key id.")

    key = cache.get_key(kid)
    try:
        claims = jwt.decode(
            token,
            key,
            algorithms=["RS256"],  # solo RS256: cierra la puerta a `none` y a la confusión HS256.
            issuer=conf["ISSUER"],
            # El access token no trae `aud`; el cliente se comprueba a mano según `token_use`.
            options={"require": ["exp", "iat", "iss", "sub"], "verify_aud": False},
        )
    except jwt.ExpiredSignatureError as error:
        raise CognitoError("The token has expired.") from error
    except jwt.InvalidIssuerError as error:
        raise CognitoError("The token is from another issuer.") from error
    except jwt.InvalidTokenError as error:
        raise CognitoError("The token is not valid.") from error

    claim = _CLIENT_CLAIM.get(claims.get("token_use"))
    if claim is None:
        raise CognitoError("The token_use is not accepted.")
    if claims.get(claim) != conf["APP_CLIENT_ID"]:
        raise CognitoError("The token is for another app client.")
    return claims


def get_or_link_user(claims: dict) -> User:
    """Devuelve el User enlazado a esta identidad de Cognito; lo crea la primera vez.

    El enlace es por issuer+sub, nunca por correo: así dos pools no se pisan y la identidad
    es estable aunque cambien el correo o el nombre de usuario en Cognito.
    """
    issuer, sub = claims["iss"], claims["sub"]
    identity = CognitoIdentity.objects.select_related("user").filter(issuer=issuer, sub=sub).first()
    if identity is not None:
        return identity.user
    try:
        with transaction.atomic():
            user = User.objects.create(username=_unique_username(claims, sub))
            user.set_unusable_password()  # entra solo por Cognito; no tiene contraseña local.
            user.save(update_fields=["password"])
            CognitoIdentity.objects.create(user=user, issuer=issuer, sub=sub)
    except IntegrityError:
        # Carrera: otra petición creó la identidad a la vez. Se usa la que ganó.
        return CognitoIdentity.objects.select_related("user").get(issuer=issuer, sub=sub).user
    return user


def _unique_username(claims: dict, sub: str) -> str:
    base = (claims.get("username") or claims.get("cognito:username") or sub)[:150]
    if not User.objects.filter(username=base).exists():
        return base
    # Choca con otro usuario: el sub lo hace único (y es estable para esta identidad).
    suffix = sub[:8]
    return f"{base[:150 - len(suffix) - 1]}-{suffix}"
