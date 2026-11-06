from uuid import uuid4

from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """Custom user from the first migration.

    Changing the user model after the first migration is very costly in Django,
    so it is defined now even though memberships and roles come later.
    """

    uuid = models.UUIDField(default=uuid4, unique=True, editable=False)
