import functools

import boto3
from django.conf import settings
from django.core.files.storage import default_storage
from storages.backends.s3 import S3Storage
from storages.utils import clean_name


# Un cliente por configuración, no por URL: crear uno monta una sesión de boto3 entera y
# /api/me firma una URL por invitación. La configuración es la clave, así que cambiar el
# endpoint o las credenciales (los tests lo hacen) da un cliente nuevo.
@functools.lru_cache(maxsize=4)
def _signing_client(endpoint_url, access_key, secret_key, region_name, client_config):
    return boto3.client(
        's3',
        endpoint_url=endpoint_url,
        aws_access_key_id=access_key,
        aws_secret_access_key=secret_key,
        region_name=region_name,
        config=client_config,
    )


def signed_url(name, expire=3600):
    """URL temporal de lectura de `name` que el navegador puede abrir.

    Se firma con un cliente apuntado a S3_SIGNING_ENDPOINT_URL: la firma v4 incluye el
    host, así que no vale firmar contra minio:9000 y cambiar el host después. Firmar no
    abre conexión. Con almacenamiento en disco no hay firma: devuelve la URL normal.
    """
    if not isinstance(default_storage, S3Storage):
        return default_storage.url(name)
    client = _signing_client(
        settings.S3_SIGNING_ENDPOINT_URL,
        default_storage.access_key,
        default_storage.secret_key,
        default_storage.region_name,
        default_storage.client_config,
    )
    return client.generate_presigned_url(
        'get_object',
        Params={'Bucket': default_storage.bucket_name, 'Key': default_storage._normalize_name(clean_name(name))},
        ExpiresIn=expire,
    )


def check_bucket():
    """Lanza si el bucket no es accesible con las credenciales de la API. En disco, nada.

    head_bucket y no exists(): exists() da False sin error si el bucket no existe.
    """
    if isinstance(default_storage, S3Storage):
        default_storage.connection.meta.client.head_bucket(Bucket=default_storage.bucket_name)
