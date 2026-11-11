from uuid import uuid4

from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """Usuario propio desde la primera migración.

    Cambiar el modelo de usuario después de la primera migración es muy costoso en Django,
    así que se define ya, aunque las membresías y los roles lleguen más tarde.
    """

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
