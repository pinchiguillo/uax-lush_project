"""Tamaño máximo del cuerpo de una petición (F6).

DRF lee el JSON del stream y se salta DATA_UPLOAD_MAX_MEMORY_SIZE, así que un usuario registrado
podía mandar cientos de MiB a un endpoint como PATCH /api/me y agotar la memoria de la tarea. Dos
defensas: el middleware corta por la cabecera Content-Length sin leer nada, y el parser cuenta los
bytes que llegan de verdad, por si la cabecera falta o miente.
"""
from io import BytesIO

from django.http import JsonResponse
from rest_framework.parsers import JSONParser

from .errors import PayloadTooLarge

# Una importación de 1000 filas pesa unos 400 KB: el JSON cabe de sobra.
MAX_JSON_BYTES = 1024 * 1024
# Las imágenes (logo, foto de producto) pesan hasta 2 MB; el resto es la cabecera del multipart.
MAX_MULTIPART_BYTES = 3 * 1024 * 1024


class BoundedJSONParser(JSONParser):
    """JSONParser que lee como mucho MAX_JSON_BYTES y rechaza con 413 el cuerpo que pase de ahí."""

    def parse(self, stream, media_type=None, parser_context=None):
        data = stream.read(MAX_JSON_BYTES + 1)
        if len(data) > MAX_JSON_BYTES:
            raise PayloadTooLarge()
        return super().parse(BytesIO(data), media_type, parser_context)


class BodyLimitMiddleware:
    """413 si Content-Length declara más del máximo, antes de que nada lea el cuerpo."""

    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        try:
            declared = int(request.META.get("CONTENT_LENGTH") or 0)
        except ValueError:
            declared = 0  # Cabecera mal formada: la rechaza el servidor o el parser, que cuenta bytes reales.
        multipart = request.META.get("CONTENT_TYPE", "").startswith("multipart/")
        if declared > (MAX_MULTIPART_BYTES if multipart else MAX_JSON_BYTES):
            return JsonResponse({"detail": str(PayloadTooLarge.default_detail)}, status=PayloadTooLarge.status_code)
        return self.get_response(request)
