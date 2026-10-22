import uuid

from django.contrib.auth.models import AbstractUser
from django.db import models


class User(AbstractUser):
    """Custom user from the first migration, with a UUID key like every other table.

    Changing the user model after the first migration is very costly in Django,
    so it is defined now even though memberships and roles come later.
    """

    id = models.UUIDField(primary_key=True, default=uuid.uuid4, editable=False)
