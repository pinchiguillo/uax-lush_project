from django.conf import settings
from django.db import models


class Theme(models.TextChoices):
    LIGHT = "light"
    DARK = "dark"
    SYSTEM = "system"


class StaffPreferences(models.Model):
    """Preferencias de cada persona del staff: las sigue a cualquier navegador."""

    user = models.OneToOneField(
        settings.AUTH_USER_MODEL, primary_key=True, on_delete=models.CASCADE, related_name="staff_preferences"
    )
    theme = models.CharField(max_length=10, choices=Theme, default=Theme.LIGHT)
    search_organizations = models.BooleanField(default=True)
    search_people = models.BooleanField(default=True)
    search_invoices = models.BooleanField(default=True)
