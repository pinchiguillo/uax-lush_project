# Imagen de producción. Etapa de build con el venv y etapa final solo con el
# runtime, como usuario sin privilegios y servida por gunicorn.
FROM python:3.14-slim AS build

ENV PIP_NO_CACHE_DIR=1 PIP_DISABLE_PIP_VERSION_CHECK=1

COPY requirements.txt /build/requirements.txt
RUN python -m venv /opt/venv \
 && /opt/venv/bin/pip install -r /build/requirements.txt


# Tests dentro del contenedor: mismo venv que producción, código del directorio.
# Los smoke tests usan SMOKE_URL (make tests lo pasa). Va antes del runtime
# porque `docker build` sin --target construye la última etapa.
FROM build AS test
ENV PATH="/opt/venv/bin:$PATH"
WORKDIR /app
COPY . .
CMD ["sh", "-c", "python manage.py check && python manage.py test"]


FROM python:3.14-slim AS prod

ENV PATH="/opt/venv/bin:$PATH" \
    PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    DJANGO_DEBUG=0 \
    DJANGO_ALLOWED_HOSTS=localhost,127.0.0.1

RUN useradd --system --uid 10001 --home-dir /app app

COPY --from=build /opt/venv /opt/venv

WORKDIR /app
COPY --chown=app:app . .

USER app
EXPOSE 8000

HEALTHCHECK --interval=30s --timeout=3s --retries=3 \
  CMD python -c "import urllib.request; urllib.request.urlopen('http://127.0.0.1:8000/health', timeout=2)"

# Las migraciones corren al arrancar: con varias tareas a la vez, la primera que
# llega aplica y las demás ven "No migrations to apply". Para un despliegue con
# muchas réplicas, pasar a una tarea one-off de migrate.
CMD ["sh", "-c", "python manage.py migrate --noinput && exec gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers 3 --access-logfile -"]
