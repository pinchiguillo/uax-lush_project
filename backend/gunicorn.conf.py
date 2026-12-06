"""Gunicorn de producción (F11).

Detrás del ALB no hay un proxy que lea el cuerpo entero antes de pasárselo a la API (como hace
nginx en desarrollo). Con workers síncronos, un cliente que declara un cuerpo grande y lo manda
a cuentagotas retiene un worker completo; con tres, la tarea deja de responder. Por eso:

- ``gthread``: cada worker atiende varias peticiones a la vez con hilos, y una conexión lenta
  ocupa un hilo, no un worker entero.
- Timeouts explícitos y por debajo del ALB.

Límite medido: gunicorn no tiene timeout de lectura por conexión en gthread, así que un cliente
lento sigue reteniendo su hilo (el ``timeout`` solo reinicia workers sin señales de vida). Antes
bastaban 3 conexiones lentas para tumbar una tarea; ahora hacen falta 12 (3 workers x 4 hilos).
Por eso en ECS hay además un nginx delante (contenedor "proxy", infrastructure/nginx/prod.conf)
que lee la petición entera antes de pasarla: con él, 60 clientes lentos no afectan a la API.
"""

import os

# En ECS, un proxy nginx ocupa el 8000 y gunicorn escucha solo en local (GUNICORN_BIND, ecs.tf).
bind = os.environ.get("GUNICORN_BIND", "0.0.0.0:8000")
accesslog = "-"

# 3 procesos por tarea, como hasta ahora. 4 hilos por proceso = 12 peticiones simultáneas y,
# con CONN_MAX_AGE, hasta 12 conexiones a Postgres por tarea (72 con las 6 tareas del autoescalado).
workers = 3
worker_class = "gthread"
threads = 4

# Un worker que no da señales en 30 s se reinicia. Por debajo de los 60 s de idle del ALB.
timeout = 30
# Al parar (despliegue), las peticiones en curso tienen 30 s para acabar.
graceful_timeout = 30
# Mayor que el idle timeout del ALB (60 s): si gunicorn cerrara antes, el ALB reutilizaría una
# conexión ya cerrada y devolvería un 502.
keepalive = 65

# Cabeceras acotadas (son los valores por defecto de gunicorn, fijados para que no cambien solos).
limit_request_line = 4094
limit_request_fields = 100
limit_request_field_size = 8190
