"""Piezas del contrato OpenAPI (drf-spectacular)."""
from drf_spectacular.views import SpectacularAPIView

from common.permissions import staff_roles

BACKOFFICE = "/api/backoffice/"


def only_api(endpoints, **kwargs):
    # El contrato es /api/; health y version son sondas de infraestructura, no parte de la API.
    return [endpoint for endpoint in endpoints if endpoint[0].startswith("/api/")]


def only_app_api(endpoints, **kwargs):
    # Lo mismo sin el backoffice: lo que puede usar una persona de un cliente.
    return [endpoint for endpoint in only_api(endpoints) if not endpoint[0].startswith(BACKOFFICE)]


class SchemaView(SpectacularAPIView):
    """GET /api/schema: el contrato entero para el staff y sin /api/backoffice/ para los demás.

    Así un cliente autenticado no recibe el mapa de la administración interna. El esquema
    completo, con el backoffice, lo valida `manage.py spectacular`, que usa los ajustes globales.
    """

    def initial(self, request, *args, **kwargs):
        # En initial() y no en get(): así se conserva el extend_schema de get() de la vista base.
        super().initial(request, *args, **kwargs)
        if not staff_roles(request.user):
            # Una instancia por petición: el ajuste no se queda para la siguiente.
            self.custom_settings = {"PREPROCESSING_HOOKS": ["common.schema.only_app_api"]}
