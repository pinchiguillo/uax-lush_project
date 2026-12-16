"""Validación de los JWT de Cognito y enlace con los usuarios.

La API acepta el token de Cognito directamente (Bearer, ADR-011). Aquí está todo lo que
no depende de HTTP: verificar la firma y las claims con PyJWT, y enlazar la identidad
(issuer + sub) con un `accounts.User`. La capa HTTP vive en ``authentication.py``.

El JWKS lo gestiona `jwt.PyJWKClient`: cachea el set, limita las recargas forzadas con un
cooldown (un `kid` inventado no dispara una descarga por petición) y, con `cache_keys`,
conserva las claves ya usadas aunque el JWKS caiga.
"""
from __future__ import annotations

import threading
import time
from uuid import uuid4

import jwt
from django.conf import settings
from django.db import IntegrityError, transaction

from .models import CognitoIdentity, User


class CognitoError(Exception):
    """Un token que no pasa la validación. El mensaje es claro y sale tal cual en el 401."""


class CognitoUnavailable(Exception):
    """No se pudo cargar el JWKS (red, respuesta inútil o URL mal configurada): 503, no 401."""


# El cliente de la app va en `client_id` en el access token y en `aud` en el id token;
# así que el claim a comprobar depende del `token_use`. Cualquier otro valor se rechaza.
_CLIENT_CLAIM = {"access": "client_id", "id": "aud"}

# Margen de reloj: PyJWT rechaza un `iat` en el futuro, y la tarea puede ir un segundo por
# detrás de Cognito. 30 s cubre el desfase sin alargar de forma apreciable la vida del token.
_LEEWAY = 30


# Tras un fallo al descargar el JWKS, segundos sin volver a intentarlo. Del orden del
# `timeout`: basta para que un worker no espere el timeout en cada petición, y un fallo
# puntual en un worker recién arrancado (sin claves en caché) solo da unos segundos de 503.
_RETRY_AFTER = 5


class JwksClient(jwt.PyJWKClient):
    """`PyJWKClient` que no reintenta la descarga durante `_RETRY_AFTER` s tras un fallo.

    El cooldown de PyJWT solo cuenta desde la última descarga buena: con el JWKS caído y su
    caché caducada, cada `kid` inventado volvería a la red y ocuparía un worker hasta el
    `timeout`. Una respuesta que no es un JWKS (HTML de un proxy, sin claves válidas) cuenta
    como caída: es un fallo de infraestructura, no del token.
    """

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._down_until = 0.0

    def fetch_data(self):
        # Solo se llama desde get_signing_key, que tiene el RLock: `_down_until` no necesita otro.
        if time.monotonic() < self._down_until:
            raise jwt.PyJWKClientConnectionError("The JWKS failed recently; not retrying yet.")
        try:
            return super().fetch_data()
        # OSError: un corte a mitad de leer el cuerpo (reset, SSL) no lo envuelve urllib.
        except (jwt.PyJWKClientError, jwt.PyJWKSetError, ValueError, OSError) as error:
            self._down_until = time.monotonic() + _RETRY_AFTER
            raise jwt.PyJWKClientConnectionError(str(error)) from error


_jwks_client: jwt.PyJWKClient | None = None
_jwks_lock = threading.Lock()


def build_jwks_client() -> jwt.PyJWKClient:
    """Cliente de JWKS. Uno por proceso; lleva su propio lock, caché y cooldown."""
    return JwksClient(
        settings.COGNITO["JWKS_URL"],
        # Conserva las claves ya usadas: una caída del JWKS no afecta a un `kid` conocido.
        cache_keys=True,
        timeout=5,
        # cooldown_duration=30 (por defecto): con el JWKS sano, como mucho una recarga forzada
        # cada 30 s, así un `kid` inventado no dispara una descarga por petición.
    )


def _get_jwks_client() -> jwt.PyJWKClient:
    global _jwks_client
    with _jwks_lock:
        if _jwks_client is None:
            _jwks_client = build_jwks_client()
        return _jwks_client


def set_jwks_client(client: jwt.PyJWKClient | None) -> None:
    """Instala (o olvida, con None) el cliente del proceso. Lo usan los tests."""
    global _jwks_client
    with _jwks_lock:
        _jwks_client = client


def validate_token(token: str, jwks_client: jwt.PyJWKClient | None = None) -> dict:
    """Devuelve las claims de un token válido o levanta CognitoError con un motivo claro."""
    conf = settings.COGNITO
    try:
        client = jwks_client or _get_jwks_client()
    except jwt.PyJWKClientError as error:
        # COGNITO_JWKS_URL vacía (DEBUG sin Cognito) o sin http(s)://: configuración, no token.
        raise CognitoUnavailable("Las claves de firma de Cognito no están configuradas.") from error
    try:
        kid = jwt.get_unverified_header(token).get("kid")
    except jwt.InvalidTokenError as error:
        raise CognitoError("El token está mal formado.") from error
    if not kid:
        raise CognitoError("El token no tiene identificador de clave.")

    try:
        signing_key = client.get_signing_key(kid)
    except jwt.PyJWKClientConnectionError as error:
        # Fallo de red hacia el JWKS: no es culpa del token, así que no es un 401.
        raise CognitoUnavailable("No se han podido cargar las claves de firma de Cognito.") from error
    except jwt.PyJWKClientError as error:
        raise CognitoError("No se ha encontrado la clave de firma del token.") from error

    try:
        claims = jwt.decode(
            token,
            signing_key.key,
            algorithms=["RS256"],  # solo RS256: cierra la puerta a `none` y a la confusión HS256.
            issuer=conf["ISSUER"],
            leeway=_LEEWAY,
            # El access token no trae `aud`; el cliente se comprueba a mano según `token_use`.
            options={"require": ["exp", "iat", "iss", "sub"], "verify_aud": False},
        )
    except jwt.ExpiredSignatureError as error:
        raise CognitoError("El token ha caducado.") from error
    except jwt.InvalidIssuerError as error:
        raise CognitoError("El token es de otro emisor.") from error
    except jwt.InvalidTokenError as error:
        raise CognitoError("El token no es válido.") from error

    claim = _CLIENT_CLAIM.get(claims.get("token_use"))
    if claim is None:
        raise CognitoError("El token_use no se admite.")
    if claims.get(claim) != conf["APP_CLIENT_ID"]:
        raise CognitoError("El token es de otro cliente de la aplicación.")
    return claims


def get_or_link_user(claims: dict) -> User:
    """Devuelve el User enlazado a esta identidad de Cognito; lo crea la primera vez.

    El enlace es por issuer+sub, nunca por correo: así dos pools no se pisan y la identidad
    es estable aunque cambien el correo o el nombre de usuario en Cognito.
    """
    issuer, sub = claims["iss"], claims["sub"]
    identity = CognitoIdentity.objects.select_related("user").filter(issuer=issuer, sub=sub).first()
    if identity is not None:
        _sync_profile(identity.user, claims)
        return identity.user

    # Se prueban varios nombres: el "bonito" y, si choca con otro usuario, sufijos únicos.
    for username in _username_candidates(claims, sub):
        try:
            with transaction.atomic():
                user = User.objects.create(username=username)
                user.set_unusable_password()  # entra solo por Cognito; no tiene contraseña local.
                user.save(update_fields=["password"])
                CognitoIdentity.objects.create(user=user, issuer=issuer, sub=sub)
            _sync_profile(user, claims)
            return user
        except IntegrityError:
            # Un IntegrityError puede ser una carrera (otra petición creó esta identidad) o un
            # choque de username. Si la identidad ya está, se usa; si no, fue el username: se
            # prueba el siguiente candidato.
            identity = CognitoIdentity.objects.select_related("user").filter(issuer=issuer, sub=sub).first()
            if identity is not None:
                return identity.user
    # Inalcanzable en la práctica: los sufijos aleatorios agotados sin encontrar hueco.
    raise CognitoError("No se ha podido asignar un nombre de usuario a la identidad.")


def _sync_profile(user: User, claims: dict) -> None:
    """Copia correo y nombre del token al usuario, guardando solo lo que cambia.

    El correo solo se acepta verificado: las invitaciones se casan por él.
    """
    values = {}
    if str(claims.get("email_verified")).lower() == "true" and claims.get("email"):
        values["email"] = claims["email"]
    for field, claim in (("first_name", "given_name"), ("last_name", "family_name")):
        # Solo si está vacío: un nombre guardado con PATCH /api/me no se pisa en la siguiente petición.
        if claims.get(claim) and not getattr(user, field):
            values[field] = claims[claim]
    changed = [f for f, v in values.items() if getattr(user, f) != v]
    if changed:
        for f in changed:
            setattr(user, f, values[f])
        user.save(update_fields=changed)


def _username_candidates(claims: dict, sub: str):
    base = (claims.get("username") or claims.get("cognito:username") or sub)[:150]
    yield base
    # Choque de username: el sub lo hace único (y es estable para esta identidad).
    suffix = sub[:8]
    yield f"{base[:150 - len(suffix) - 1]}-{suffix}"
    # Último recurso (si hasta el sufijo del sub choca): sufijos aleatorios cortos.
    for _ in range(5):
        token = uuid4().hex[:12]
        yield f"{base[:150 - len(token) - 1]}-{token}"
