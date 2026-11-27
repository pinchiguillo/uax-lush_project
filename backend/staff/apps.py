from django.apps import AppConfig


class StaffConfig(AppConfig):
    """API del backoffice: lo que hace el staff de Estiba sobre las organizaciones y las personas."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "staff"

    def ready(self):
        from . import signals  # noqa: F401 (abre la cuenta de cada organización nueva)
