# lush_project

Monorepo con dos frontends Vite + React + TypeScript, una API Django con Django REST
framework y la infraestructura para desplegarlos en AWS.

Todo corre en contenedores o en procesos que orquesta el `Makefile`. El host necesita
`make`, Docker, `curl` y Node 24 (las apps Vite corren en el host con `make up`); para
desplegar, además, la CLI de AWS y Terraform.

## Servicios

| Servicio | Directorio | Tecnología | Puerto local | Variable |
|---|---|---|---|---|
| `app` | `app/` | Vite + React + TS | 5190 | `APP_PORT` |
| `backoffice` | `backoffice/` | Vite + React + TS | 5191 | `BACKOFFICE_PORT` |
| `backend` | `backend/` | Django 6 + DRF, gunicorn | 8100 | `BACKOFFICE_API_PORT` |
| `postgres` | solo en `infrastructure/` | Postgres 17 | ninguno | sin publicar |

La API expone `GET /health` (estado) y `GET /version` (versión, de `APP_VERSION`), públicos los dos.
Los recursos de los modelos cuelgan de `/api/` (por ejemplo `GET /api/products`): exigen sesión
iniciada, se identifican por `uuid`, se listan paginados (`?limit=` y `?offset=`) y los que solo
escribe el sistema (stock, movimientos, alertas, eventos de salida, usuarios y auditoría) son de
solo lectura.
Las plantillas de configuración son `example.env` (raíz, puertos y publicación),
`backend/example.env` (Django) e `infrastructure/example.env` (compose).
Los `.env` reales no van al repo; `make install` los crea desde las plantillas.

## Desarrollo local: `make`

| Objetivo | Qué hace |
|---|---|
| `make install` | Crea los `.env` que falten (raíz, apps, `infrastructure/`) y ejecuta `npm ci` en las apps. |
| `make up` | Levanta el stack de Docker (API y Postgres) y las apps Vite en segundo plano. Logs y pids en `.logs/`. |
| `make down` | Para las apps y el stack de Docker. Los datos de Postgres se conservan en el volumen `pgdata`. |
| `make clear` | Vuelve a estado de fábrica: para todo, borra los `.env`, los volúmenes de Docker (datos de Postgres) y `.logs/`. Pide confirmación; `CONFIRM=yes` la salta. Después, `make install && make up`. |
| `make urls` | Lista las URLs de los servicios. |
| `make update` | Para el stack, actualiza (git pull si es repo, `npm update` si no) y lo vuelve a levantar si estaba levantado. |
| `make tests` | Tests en contenedores (ver abajo). |

`make up` comprueba antes de arrancar que ningún puerto esté ocupado, y se niega
si dos servicios comparten puerto. La API corre en Docker junto a Postgres, no en el
host: Postgres no publica puertos, así que solo la API puede alcanzarlo. `make up`
necesita `infrastructure/.env` (lo crea `make install`) con `POSTGRES_PASSWORD`.

Si la API se cae con `password authentication failed`, la contraseña no coincide con la
del volumen `pgdata`: Postgres solo la lee al crear el volumen. Usa la original, o
borra el volumen si los datos de desarrollo no te importan: `make down` y después
`docker volume rm infrastructure_pgdata`.

### Tests

`make tests` ejecuta lint, build y Vitest de App con Node en el host. Los demás
proyectos construyen su etapa `test` y la ejecutan en un contenedor:

- **Vite** (`app`, `backoffice`): lint, build y Vitest. Cada app tiene un test de
  render (`src/App.test.tsx`) y un smoke test contra el servidor (`tests/smoke.test.ts`).
- **Backend**: `manage.py check` y `manage.py test`: tests unitarios de los endpoints
  y smoke tests contra `/health` y `/version` del servidor levantado.

Los smoke tests reciben `SMOKE_URL` y se omiten si no está definido. Si el stack no
está levantado entero, `make tests` lo levanta, ejecuta los tests y lo apaga aunque
fallen. Si ya estaba levantado, solo ejecuta los tests. Los contenedores usan
`--network host`, así que el flujo está pensado para Linux.

## Publicación: `make build`, `audit`, `push`, `publish`

- **`make build`**: genera los estáticos de App en `app/dist`, sin Docker ni nginx.
  Su alojamiento se configura por separado; `make push` no publica estos estáticos.
  Construye la etapa `prod` de Backoffice y Backend como `lush-<servicio>:RELEASE`.
  Backoffice usa nginx sin privilegios (puerto 8080, fallback de SPA).
  El backend es gunicorn como usuario sin privilegios, con
  healthcheck sobre `/health`.
- **`make audit`**: `npm audit --omit=dev --audit-level=high` en las apps y `pip-audit`
  sobre `requirements.txt` del backend, todo en contenedores. Falla con
  vulnerabilidades high o critical (y `pip-audit` con cualquiera).
- **`make push`**: pasa siempre por `audit`. Si `PUBLISH_REGISTRY` está vacío, no sube
  nada. Si tiene valor, etiqueta y sube las imágenes; si el registro es ECR, hace login
  y crea los repositorios `lush-<servicio>` con tags inmutables y escaneo al subir.
- **`make publish`**: `tests` → `build` → `push`.

`RELEASE` es el tag de las imágenes y sale del fichero `VERSION`, que va al repo: ningún
`.env` local lo tapa. ECR no admite reescribir tags: sube `VERSION` en cada release. En
producción, `/version` devuelve ese mismo valor. `PLATFORM` es `linux/amd64`, porque es
lo que construye este equipo.

## Despliegue: `make deploy`

`make deploy` **no construye**. Exige que `make publish` haya dejado la imagen
`lush-backend:RELEASE` en local y que `PUBLISH_REGISTRY` esté definido. Después hace
`push` (con auditoría) y `terraform apply` con `image_registry` y `image_tag`. Terraform
pide confirmación antes de cambiar nada.

Hace falta `TF_STATE_BUCKET`, un bucket S3 para el estado remoto que tiene que existir
antes del primer despliegue, y en `prod` el ARN de un certificado ACM, que el Makefile no
pasa y va como `TF_VAR_certificate_arn`:

```sh
TF_VAR_certificate_arn=<arn-del-certificado> make deploy TF_STATE_BUCKET=mi-bucket-de-estado PUBLISH_REGISTRY=<cuenta>.dkr.ecr.eu-west-1.amazonaws.com
```

## Infraestructura

### Desarrollo: `infrastructure/docker-compose.yml`

- `api`: el backend con `Dockerfile.dev`, con `../backend` montado en `/app`
  y el runserver recargando al guardar.
- `postgres`: Postgres 17 con volumen propio. **No publica ningún puerto**: solo está
  en la red `db`, que es `internal: true`. La API está en `web` (publicada en
  `API_PORT`) y en `db`.

`make up` lo levanta junto a las apps, y `make down` lo baja. `make install` crea
`infrastructure/.env` desde `infrastructure/example.env`: revisa `POSTGRES_PASSWORD`
antes del primer `make up`.

### Producción: `infrastructure/terraform/`

- **Red**: VPC de 2 zonas, subredes públicas para el ALB y privadas para tareas y base,
  un solo NAT gateway.
- **Entrada**: ALB público. Con `certificate_arn`, HTTPS y redirección desde HTTP. En
  `prod` el certificado es obligatorio (precondición de Terraform).
- **Servicio**: ECS Fargate, tareas sin IP pública, sistema de ficheros de solo lectura
  (con `/tmp` escribible) y escalado de 2 a 6 tareas por CPU al 60 %.
  `cpu_architecture` es `X86_64` por defecto; `ARM64` es más barato y exige construir
  con `PLATFORM=linux/arm64`.
- **Base**: RDS Postgres 17 en subredes privadas, cifrada, sin acceso público, con
  Multi-AZ, protección contra borrado y conexiones SSL obligatorias. La contraseña la
  genera y guarda RDS en Secrets Manager.
- **Secretos**: `DJANGO_SECRET_KEY` en Secrets Manager, inyectado como secreto en el
  contenedor. Nunca va en la imagen ni en el repo.
- **Seguridad de red**: la base solo admite el puerto 5432 desde el security group de
  las tareas; las tareas solo admiten el 8000 desde el ALB.
- **Logs**: CloudWatch, 30 días de retención.

ECR no lo gestiona Terraform: lo crea `make push`, para que el primer despliegue no
dependa de un orden imposible.

### Pendiente antes de producción real

- `migrate` se ejecuta al arrancar cada tarea. Debería ser una tarea única antes del
  despliegue.
- La API conecta a Postgres con el usuario master de RDS. Conviene un rol de aplicación
  con privilegios mínimos.
- Sin VPC flow logs, sin alarmas de CloudWatch y sin endpoints de VPC para ECR y
  Secrets Manager (todo sale por el NAT).

## Flujo de ramas

- `develop` es la rama de integración. `main` recibe solo los releases que salen de `develop`.
- Cada trabajo nace de un issue, con la rama vinculada a él:

  ```sh
  gh issue develop <n> --base develop --name feature/<n>-<slug> --checkout
  ```

  Para arreglos urgentes, `hotfix/<n>-<slug>`.
- El PR va a `develop` y enlaza el issue (`Issue: #<n>`). `CODEOWNERS` asigna la
  aprobación al propietario. Las palabras de cierre (`Closes #<n>`) solo actúan en la
  rama por defecto, `main`: van en el PR de release de `develop` a `main`, uno por issue
  incluido, para que se cierren al publicar.
- Por convención, solo el propietario abre PRs a `main`.

## Estructura

La especificación de [datos legales de las organizaciones (#46)](docs/organization-legal-requirements.md)
define los campos fiscales, validación del NIF, facturación, privacidad y permisos
de edición para la pestaña General de Configuración.

```
app/                  frontend Vite (estáticos en dist, sin Dockerfile)
backoffice/           frontend Vite de back office (misma estructura)
backend/              API Django + DRF (Dockerfile con etapas build, test, prod)
infrastructure/       compose de desarrollo y Terraform de producción
Makefile              todos los flujos anteriores
example.env           puertos y PUBLISH_REGISTRY
VERSION               versión de las imágenes (RELEASE)
```
