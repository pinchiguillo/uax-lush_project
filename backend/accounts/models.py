from uuid import uuid4

from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """Usuario propio desde la primera migración.

    Cambiar el modelo de usuario después de la primera migración es muy costoso en Django,
    así que se define ya, aunque las membresías y los roles lleguen más tarde.
    """

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
    auto_enter_last_organization = models.BooleanField(default=False)
    last_organization = models.ForeignKey(
        "organizations.Organization", null=True, blank=True, on_delete=models.SET_NULL, related_name="+"
    )


class CognitoIdentity(models.Model):
    """Enlaza una identidad de Cognito con un User.

    El enlace es siempre por `issuer` + `sub`, nunca por el correo: dos pools (el local y
    el de producción) pueden repetir un correo, pero el par issuer+sub es único y estable,
    así que es lo que identifica a la persona entre peticiones.
    """

    user = models.ForeignKey(User, on_delete=models.CASCADE, related_name="cognito_identities")
    # El issuer es una URL (el `iss` del token); se guarda como texto opaco, es solo una clave.
    issuer = models.CharField(max_length=255)
    sub = models.CharField(max_length=255)
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["issuer", "sub"], name="unique_cognito_identity"),
        ]

    def __str__(self):
        return f"{self.issuer}#{self.sub}"
