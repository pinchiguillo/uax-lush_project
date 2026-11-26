from django.apps import AppConfig


class StaffConfig(AppConfig):
    """API del backoffice: lo que hace el staff de Estiba sobre las organizaciones y las personas."""

    default_auto_field = "django.db.models.BigAutoField"
    name = "staff"
