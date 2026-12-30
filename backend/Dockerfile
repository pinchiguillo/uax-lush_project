# syntax=docker/dockerfile:1
# Imagen de producción. Etapa de build con el venv y etapa final solo con el
# runtime, como usuario sin privilegios y servida por gunicorn.
# Alpine ocupa menos que slim, y todas las dependencias tienen wheel para musl.
FROM python:3.14-alpine AS build

ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1

COPY requirements.txt /build/requirements.txt
# El venv no lleva pip: instala el de la imagen base.
RUN python -m venv --without-pip /opt/venv \
 && pip --python /opt/venv/bin/python install -r /build/requirements.txt


# Tests dentro del contenedor: mismo venv que producción, código del directorio.
# Los smoke tests usan SMOKE_URL (make tests lo pasa). Va antes del runtime
# porque `docker build` sin --target construye la última etapa.
FROM build AS test
ENV PATH="/opt/venv/bin:$PATH"
# Solo en esta etapa: la de producción copia el venv de `build`.
RUN pip --python /opt/venv/bin/python install ruff==0.17.7
WORKDIR /app
COPY . .
CMD ["sh", "-c", "ruff check . && python manage.py check && python manage.py test"]


FROM python:3.14-alpine AS prod

ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DJANGO_DEBUG=0 \
    DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1

# Enlaza el paquete de GHCR con el repositorio: hereda su visibilidad (privada) y permisos.
LABEL org.opencontainers.image.source=https://github.com/pinchiguillo/uax-lush_project

# La imagen base va por detrás de los parches de Alpine: sin actualizar, Trivy la rechaza.
# El pip de la imagen base no se usa en producción y trae un setuptools con CVE-2025-47273.
RUN apk upgrade --no-cache \
 && adduser -S -D -H -u 10001 -h /app app \
 && python -m pip uninstall -q -y pip

# Del venv se queda fuera lo que no se usa: las traducciones que no son español ni
# inglés, y los servicios de AWS de botocore. Debajo vuelven los que se llaman (S3,
# Cognito y sts, para las credenciales): un cliente de boto3 nuevo se añade aquí.
COPY --from=build \
  --exclude=**/locale/[a-df-z]* --exclude=**/locale/e[a-mo-rt-z]* \
  --exclude=**/botocore/data/*/* \
  /opt/venv /opt/venv
ARG BOTO=/opt/venv/lib/python3.14/site-packages/botocore/data
COPY --from=build $BOTO/s3 $BOTO/s3
COPY --from=build $BOTO/sts $BOTO/sts
COPY --from=build $BOTO/cognito-idp $BOTO/cognito-idp

WORKDIR /app
COPY --chown=app \
  --exclude=**/tests --exclude=**/tests.py --exclude=**/test_*.py --exclude=**/*testing*.py \
  --exclude=bench --exclude=ruff.toml --exclude=requirements.txt \
  . .

USER app
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)"

# Las migraciones corren al arrancar: con varias tareas a la vez, la primera que
# llega aplica y las demás ven "No migrations to apply". Para un despliegue con
# muchas réplicas, pasar a una tarea one-off de migrate.
CMD ["sh", "-c", "python manage.py migrate --noinput && exec gunicorn config.wsgi:application -c gunicorn.conf.py"]
