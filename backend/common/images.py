"""Subida de imágenes (logo, foto de producto) al almacenamiento por defecto."""
import warnings
from uuid import uuid4

from django.core.files.storage import default_storage
from django.db import transaction
from PIL import Image
from rest_framework.exceptions import ValidationError

MAX_BYTES = 2 * 1024 * 1024
MAX_SIDE = 4096
EXTENSIONS = {"PNG": "png", "JPEG": "jpg", "WEBP": "webp"}
CONTENT_TYPES = {"PNG": "image/png", "JPEG": "image/jpeg", "WEBP": "image/webp"}


def _invalid(message):
    return ValidationError({"file": [message]})


def store_image(upload, prefix: str) -> str:
    """Valida la imagen por su contenido (nunca por nombre o Content-Type) y devuelve la clave guardada."""
    if upload is None:
        raise _invalid("No se ha enviado ningún fichero.")
    if upload.size > MAX_BYTES:
        raise _invalid("La imagen pesa más de 2 MB.")
    try:
        # Una bomba de descompresión avisa antes de fallar: el aviso también es un rechazo.
        with warnings.catch_warnings():
            warnings.simplefilter("error", Image.DecompressionBombWarning)
            with Image.open(upload, formats=list(EXTENSIONS)) as image:
                image.verify()
                fmt, size = image.format, image.size
    except Exception:
        raise _invalid("El fichero no es una imagen válida.") from None
    if fmt not in EXTENSIONS:
        raise _invalid("Solo se admiten imágenes PNG, JPEG y WEBP.")
    if max(size) > MAX_SIDE:
        raise _invalid("La imagen mide más de 4096 px por un lado.")
    upload.seek(0)
    # django-storages usa el Content-Type del cliente: se fija el del formato detectado (evita HTML servido como imagen).
    upload.content_type = CONTENT_TYPES[fmt]
    return default_storage.save(f"{prefix}/{uuid4().hex}.{EXTENSIONS[fmt]}", upload)


def delete_after_commit(name):
    if name:
        transaction.on_commit(lambda: default_storage.delete(name))


def replace_image(instance, field: str, upload, prefix: str):
    """Guarda la nueva y borra la anterior solo cuando la transacción se confirma."""
    previous = getattr(instance, field).name
    new = store_image(upload, prefix)
    try:
        setattr(instance, field, new)
        instance.save(update_fields=[field])
    except BaseException:
        # Si el guardado falla, la clave nueva quedaría huérfana. Una reversión posterior no la cubre.
        default_storage.delete(new)
        raise
    delete_after_commit(previous)


def clear_image(instance, field: str) -> bool:
    """Quita la imagen y borra su fichero al confirmar. False si no había."""
    previous = getattr(instance, field).name
    if not previous:
        return False
    setattr(instance, field, None)
    instance.save(update_fields=[field])
    delete_after_commit(previous)
    return True
