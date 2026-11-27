"""Piezas del contrato OpenAPI (drf-spectacular)."""


def only_api(endpoints, **kwargs):
    # El contrato es /api/; health y version son sondas de infraestructura, no parte de la API.
    return [endpoint for endpoint in endpoints if endpoint[0].startswith("/api/")]
