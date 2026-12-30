# Lush Project

Sistema de gestión de almacenes: inventario por ubicación y lote, recepciones, pedidos, traspasos,
recuentos y un backoffice para el equipo que da el servicio. En la interfaz se llama **Estiba**.

- [Estructura](#estructura)
- [Tecnologías](#tecnologías)
- [Instalación](#instalación)
- [Despliegue](#despliegue)
- [Contribuir](#contribuir)
- [Autores](#autores)
- [Licencia](#licencia)

La referencia de la API (sesión, roles, límites y variables) está en [docs/api.md](docs/api.md).

## Estructura

Es un monorepo con cuatro proyectos:

- **`app/`**: la aplicación de los clientes. Inventario, lotes, recepciones, pedidos, traspasos,
  recuentos, plano del almacén e informes.
- **`backoffice/`**: la herramienta interna del equipo. Organizaciones, personas, facturación,
  soporte y auditoría.
- **`auth/`**: registro, inicio de sesión y recuperación de contraseña para las otras dos.
- **`backend/`**: la API que usan las tres.

```
app/                          frontend de los clientes (estáticos, sin imagen)
auth/                         frontend de inicio de sesión (estáticos, sin imagen)
backoffice/                   frontend interno (imagen nginx)
backend/                      API Django + DRF
  config/ core/ common/       ajustes, salud, seed y utilidades compartidas
  accounts/ organizations/    usuarios, Cognito, organizaciones, miembros e invitaciones
  catalog/ warehouses/        productos, lotes, almacenes y ubicaciones
  inventory/ orders/          stock, ajustes, recuentos y pedidos
  receiving/ transfers/       recepciones y traspasos entre almacenes
  alerts/ audit/ reports/     alertas, auditoría encadenada, panel e informes
  integrations/ staff/        canales externos y API del backoffice
  bench/                      datos para medir el rendimiento
infrastructure/
  compose.yml, nginx/         stack de desarrollo
  cognito-local/              emulador de Cognito
  terraform/                  producción en AWS
  terraform-v3/               entorno develop-floci
docs/api.md                   referencia de la API
.github/                      CI, plantillas y CODEOWNERS
.claude/                      skills, agentes y permisos de Claude Code
Makefile                      todos los comandos
VERSION                       versión de las imágenes
```

## Tecnologías

| Parte | Tecnologías |
|---|---|
| Frontends | React 19, TypeScript, Vite 8 y React Router; Tailwind CSS en `app` |
| API | Python 3.14, Django 6, Django REST framework, drf-spectacular (OpenAPI) y gunicorn |
| Datos | Postgres 17, Valkey 8 (compatible con Redis) y Cloudflare R2 para los ficheros |
| Identidad | Amazon Cognito |
| Infraestructura | Docker, Terraform, AWS (ECS Fargate, RDS, ElastiCache) y Cloudflare |
| Calidad | Vitest, oxlint, Ruff, pip-audit, npm audit, Trivy y GitHub Actions |

En local, MinIO hace de R2, cognito-local de Cognito y nginx de puerta de entrada a la API.

## Instalación

### Requisitos

Hace falta Linux con `make`, Docker, `curl` y Node 24. Python no: la API corre en Docker. Para
desplegar, además, la CLI de AWS y Terraform.

### Primer arranque

```sh
make install                  # crea los .env que falten e instala las dependencias
make up                       # levanta todo y muestra las URLs
make seed EMAIL=tu@correo     # organización de demostración, contigo de administrador
```

1. Abre http://localhost:5192 y regístrate con ese correo. El código de confirmación sale en
   `docker compose -f infrastructure/compose.yml logs cognito-local`. También puedes usar la cuenta de
   prueba, `claude@lush.test` con contraseña `claude@1`: solo existe en el emulador.
2. Abre http://localhost:5190, acepta la invitación si te la muestra y elige la organización.
3. Para entrar en el backoffice (http://localhost:5191), date un rol de staff después de tu primer
   acceso:

   ```sh
   docker compose -f infrastructure/compose.yml exec api python manage.py grant_staff tu@correo admin
   ```

`make down` lo para todo y conserva los datos.

**Si la API no arranca con `password authentication failed`**, la contraseña de
`infrastructure/.env` no es la del volumen `pgdata`: Postgres solo la lee al crearlo. Pon la original
o, si los datos no te importan, `make down` y `docker volume rm infrastructure_pgdata`.

### Servicios y puertos

| Servicio | Tecnología | Puerto local | Variable |
|---|---|---|---|
| `app` | Vite + React | 5190 | `APP_PORT` |
| `backoffice` | Vite + React | 5191 | `BACKOFFICE_PORT` |
| `auth` | Vite + React | 5192 | `AUTH_PORT` |
| `gateway` → `api` | nginx delante de Django 6 + DRF | 8100 | `BACKOFFICE_API_PORT` |
| `minio` | MinIO, hace de Cloudflare R2 | 9100 (S3) y 9101 (consola) | `MINIO_PORT`, `MINIO_CONSOLE_PORT` |
| `cognito-local` | Emulador de Cognito | 9102 | `COGNITO_LOCAL_PORT` |
| `postgres` | Postgres 17 | sin publicar | |
| `redis` | Valkey 8 | sin publicar | |

Las apps Vite corren en el host y el resto en Docker (`infrastructure/compose.yml`). Todo lo que
Docker publica escucha solo en `127.0.0.1`. Hay dos redes:

| Red | Servicios |
|---|---|
| `edge` | `gateway`, `api`, `minio`, `minio-init`, `cognito-local` |
| `data` (interna) | `api`, `postgres`, `redis` |

La API es el único puente entre las dos, y solo se llega a ella por el gateway. El código de
`backend/` está montado en el contenedor y se recarga al guardar. `minio-init` crea el bucket en
cada arranque y lo deja con lectura pública por objeto, sin listado: no subas ahí nada privado.

Detalles del emulador de Cognito: [infrastructure/cognito-local/README.md](infrastructure/cognito-local/README.md).

### Configuración

Los `.env` reales no van al repositorio. `make install` los crea desde estas plantillas:

| Plantilla | Qué configura |
|---|---|
| `example.env` | Puertos, `PUBLISH_REGISTRY` y las `VITE_*` que usa `make build`. |
| `infrastructure/example.env` | Contraseñas y bucket del stack. |
| `backend/example.env` | Django fuera de Docker. Dentro mandan las variables del compose. |
| `example.env` de `app/`, `auth/` y `backoffice/` | Las `VITE_*` de desarrollo. |

`make install` y `make up` generan `REDIS_PASSWORD` y `MINIO_ROOT_PASSWORD` si están vacías.
`POSTGRES_PASSWORD` no se genera: revísala antes del primer `make up`.

**Frontends.** Todas las variables son públicas y Vite las fija al compilar: reinicia el servidor
si cambias alguna.

| Proyecto | Variables |
|---|---|
| `auth` | `VITE_COGNITO_ENDPOINT`, `VITE_COGNITO_CLIENT_ID`, `VITE_APP_URL`, `VITE_BACKOFFICE_URL` |
| `app` | `VITE_AUTH_URL`, `VITE_API_URL` |
| `backoffice` | `VITE_AUTH_URL`, `VITE_API_URL`, `VITE_APP_URL` (para «Ir a la app») |

Las variables de la API están en [docs/api.md](docs/api.md#variables-de-entorno).

### Comandos

Usa siempre `make`, no comandos sueltos.

| Comando | Qué hace |
|---|---|
| `make install` | Crea los `.env` que falten, sin pisar los existentes, y ejecuta `npm ci` en las apps. |
| `make up` | Levanta el stack de Docker y las apps Vite en segundo plano (logs en `.logs/`). Se niega si un puerto está ocupado o repetido. |
| `make down` | Lo para todo. Conserva los datos de Postgres, MinIO y cognito-local. |
| `make urls` | Lista las URLs. |
| `make health` | Comprueba el healthcheck de cada contenedor y hace una petición a cada URL. Falla si algo no está sano. |
| `make seed EMAIL=<correo>` | Crea la organización de demostración: plan Profesional, 2 almacenes, 8 productos con lotes, pedidos, recepciones, un traspaso y un recuento. Se puede repetir: no duplica datos y asegura el acceso de `EMAIL`. |
| `make update` | Para el stack, ejecuta `npm update` en las apps y lo vuelve a levantar si lo estaba. Modifica los `package-lock.json`. |
| `make clear` | **Destructivo.** Borra los `.env`, los volúmenes de Docker y `.logs/`. Pide confirmación (`CONFIRM=yes` la salta). |
| `make tests` | Todos los tests (ver [Tests](#tests)). |
| `make remote-tests REMOTE_URL=<url>` | Tests de conexión contra un servidor desplegado. |
| `make audit` | Vulnerabilidades de las dependencias. |
| `make build` | Imágenes de producción de `backoffice` y `backend`, y estáticos de `app` y `auth`. |
| `make build-backend`, `check-backend`, `scan-backend`, `push-backend` | Construir, comprobar, analizar y subir solo la imagen del backend. |
| `make push`, `make publish` | Subir las imágenes; `publish` encadena `tests`, `build` y `push`. |
| `make tf-init`, `make deploy` | Terraform de producción (ver [Despliegue](#despliegue)). |

## Despliegue

### Publicar una versión

La versión sale del fichero `VERSION` y es el tag de las imágenes (`RELEASE`). Un tag ya subido no se
reescribe: sube `VERSION` en cada release.

- **`make build`** crea `lush-backoffice:RELEASE` y `lush-backend:RELEASE`, y los estáticos de `app` y
  `auth` en `dist/`. Exige las seis `VITE_*` en el `.env` de la raíz.
- **`make audit`** ejecuta `npm audit` (falla con high o critical) y `pip-audit` (falla con cualquier
  vulnerabilidad, salvo las excepciones anotadas en el `Makefile`).
- **`make push`** pasa por `audit` y sube las imágenes a `PUBLISH_REGISTRY`. Vacío, no sube nada. En
  ECR hace login y crea los repositorios, con tags inmutables.
- **`make publish`** encadena `tests`, `build` y `push`.

#### Imagen del backend

`backend/Dockerfile` tiene tres etapas: `build` (dependencias), `test` (la de `make tests`) y `prod`,
que corre como usuario sin privilegios y no lleva tests, pip, ruff ni ficheros `.env`.

Para ahorrar espacio, `prod` solo conserva las definiciones de boto3 de S3, Cognito y STS. **Si el
código llama a otro servicio de AWS**, añade su `COPY` en el `Dockerfile` y su cliente en
`make check-backend`: si no, falla en producción aunque en los tests funcione.

#### Registry

- **GHCR.** En cada push a `main`, si pasan los tests y la auditoría, el CI construye la imagen, la
  comprueba, la analiza con Trivy (falla con high o critical) y la sube como
  `ghcr.io/pinchiguillo/lush-backend:<VERSION>`. En los PR a `main` hace lo mismo sin subirla. El
  informe queda en el artefacto `trivy-backend`. Si el paquete es privado, para descargarlo hace falta
  `docker login ghcr.io` con un token que tenga `read:packages`.
- **ECR de Floci** (servidor de desarrollo). Por túnel SSH:

  ```sh
  ssh -fN -L 5100:127.0.0.1:5100 lush-deploy
  make build-backend
  make push-backend PUBLISH_REGISTRY=localhost:5100/000000000000/us-east-1/almacenes BACKEND_REPO=app
  ```

### Entornos

Hay dos configuraciones de Terraform independientes:

| Directorio | Para qué | Cómo se aplica |
|---|---|---|
| `infrastructure/terraform` | Producción en AWS: ALB, ECS Fargate, RDS y ElastiCache | `make deploy` |
| `infrastructure/terraform-v3` | Entorno develop-floci (AWS emulado en la VM `lush-deploy`, publicado por un túnel de Cloudflare) y una variante para AWS real | `terraform` a mano, según [su README](infrastructure/terraform-v3/README.md) |

El entorno develop-floci publica la API en https://lush-api.routes.dcs.codes y Cognito en
https://lush-cognito.routes.dcs.codes.

Los tres frontends tienen además un proyecto en Cloudflare Pages (`lush-app`, `lush-backoffice` y
`lush-auth`) que se construye con los push a GitHub. Su configuración está en el panel de Cloudflare,
no en este repositorio.

### Producción: `make deploy`

No construye nada: exige que `make publish` haya dejado `lush-backend:RELEASE` en el Docker local.
Pasa la auditoría, sube las imágenes y ejecuta `terraform apply`, que pide confirmación.

Antes del primer despliegue tienen que existir el bucket S3 del estado, el pool de Cognito, el bucket
de Cloudflare R2, el certificado de ACM y un secreto con el token de R2 (lectura y escritura), con la
clave de cifrado por defecto:

```sh
aws secretsmanager create-secret --region eu-west-1 --name lush-prod/r2-credentials \
  --secret-string '{"access_key_id":"<id>","secret_access_key":"<secreto>"}'
```

| Variable | Qué es |
|---|---|
| `PUBLISH_REGISTRY` | Registro del que ECS saca la imagen. |
| `TF_STATE_BUCKET` | Bucket del estado de Terraform. |
| `TF_VAR_cognito_issuer`, `TF_VAR_cognito_app_client_id`, `TF_VAR_cognito_jwks_url` | Pool de Cognito. |
| `TF_VAR_s3_endpoint_url`, `TF_VAR_s3_bucket`, `TF_VAR_s3_public_url` | Bucket de R2. |
| `TF_VAR_s3_credentials_secret_arn` | ARN completo del secreto anterior. |
| `TF_VAR_cors_allowed_origins` | Orígenes de los frontends, separados por comas. |
| `TF_VAR_app_public_url` | URL pública de la app. |
| `TF_VAR_allowed_hosts` | Dominios de la API, separados por comas, sin esquema, puerto ni ruta. |
| `TF_VAR_certificate_arn` | Certificado de ACM. Obligatorio en `prod`, pero lo exige Terraform y no `make deploy`. |

```sh
TF_VAR_cognito_issuer=https://cognito-idp.eu-west-1.amazonaws.com/<pool> \
TF_VAR_cognito_app_client_id=<cliente> \
TF_VAR_cognito_jwks_url=https://cognito-idp.eu-west-1.amazonaws.com/<pool>/.well-known/jwks.json \
TF_VAR_s3_endpoint_url=https://<cuenta>.r2.cloudflarestorage.com \
TF_VAR_s3_bucket=<bucket> \
TF_VAR_s3_public_url=https://<dominio-público-del-bucket> \
TF_VAR_s3_credentials_secret_arn=<arn-del-secreto> \
TF_VAR_cors_allowed_origins=https://<app>,https://<backoffice>,https://<auth> \
TF_VAR_app_public_url=https://<app> \
TF_VAR_allowed_hosts=<dominio-de-la-api> \
TF_VAR_certificate_arn=<arn-del-certificado> \
make deploy TF_STATE_BUCKET=<bucket-de-estado> PUBLISH_REGISTRY=<cuenta>.dkr.ecr.eu-west-1.amazonaws.com
```

Qué crea:

- **Entrada**: un ALB público con HTTPS y redirección desde HTTP.
- **API**: ECS Fargate en subredes privadas, de 2 a 6 tareas según la CPU, con el sistema de ficheros
  de solo lectura. La salida a internet va por un NAT.
- **Datos**: RDS Postgres 17 (Multi-AZ, cifrada, con TLS obligatorio y protección contra borrado) y
  ElastiCache con Valkey 8. Solo aceptan conexiones de las tareas.
- **Secretos** en Secrets Manager. Terraform genera la contraseña de Postgres, la clave de Django y el
  token de Valkey. La de Postgres no queda en el estado ni rota sola: para cambiarla, sube
  `postgres_password_version` en `secrets.tf` y vuelve a aplicar.

Las tareas leen los secretos al arrancar: si cambias el token de R2, fuerza un despliegue nuevo del
servicio. Los repositorios de ECR los crea `make push`, no Terraform.

Para dar un rol de staff en producción, lanza una tarea puntual:

```sh
aws ecs run-task --cluster <cluster> --launch-type FARGATE --task-definition <proyecto>-backend \
  --network-configuration 'awsvpcConfiguration={subnets=[<subred privada>],securityGroups=[<sg de la API>]}' \
  --overrides '{"containerOverrides":[{"name":"backend","command":["python","manage.py","grant_staff","<usuario>","admin"]}]}'
```

### Pendiente antes de producción real

- Enviar los correos de invitación: hoy Django solo los escribe en el log.
- Aplicar las migraciones en una tarea única, no al arrancar cada tarea.
- Conectar a Postgres con un rol de mínimos privilegios, no con el usuario maestro.
- Añadir VPC flow logs, alarmas de CloudWatch y endpoints de VPC para ECR y Secrets Manager.

## Contribuir

- `develop` es la rama de integración y `main` recibe las releases. Las dos exigen PR, una aprobación y
  el CI en verde.
- Cada trabajo nace de un issue, con su rama:

  ```sh
  gh issue develop <n> --base develop --name feature/<n>-<slug> --checkout
  ```

  Para arreglos urgentes, `hotfix/<n>-<slug>`.
- El PR va a `develop` y enlaza el issue con `Issue: #<n>`. `Closes #<n>` solo cierra el issue en los PR
  a `main`.

Las reglas para trabajar con Claude Code están en [CLAUDE.md](CLAUDE.md).

### Tests

`make tests` levanta el stack si no lo está, pasa todos los tests y lo deja como estaba.

- **Frontends**: lint (oxlint), build y Vitest, con un smoke test contra el servidor. `app` y `auth`
  usan el Node del host; `backoffice`, su imagen de test.
- **Backend**: `ruff check`, `manage.py check` y `manage.py test`. Se ejecuta dos veces, en SQLite y
  contra el Postgres del stack, porque los bloqueos de fila y los triggers solo se prueban en Postgres.
- **Cognito**: al final, `accounts.test_cognito_live` pide un token real a cognito-local y lo valida.

El CI (`.github/workflows/tests.yml`) ejecuta `make tests` y `make audit` en cada PR y en cada push a
`develop` y `main`.

#### Contra un servidor desplegado

`make remote-tests` lanza `backend/core/test_remote.py`: `/health`, `/version`, `/health/deep` y
`/api/me` sin token (401) y con él (200). Las credenciales van en variables del shell, nunca en un
fichero del repositorio:

```sh
export REMOTE_COGNITO_ENDPOINT=https://lush-cognito.routes.dcs.codes REMOTE_COGNITO_CLIENT_ID=<cliente del pool>
export REMOTE_TEST_USERNAME=<correo del usuario>
read -rsp "Contraseña: " REMOTE_TEST_PASSWORD && export REMOTE_TEST_PASSWORD
make remote-tests REMOTE_URL=https://lush-api.routes.dcs.codes
```

## Autores

Lush Project lo hemos desarrollado:

- [Encina Fernández Rodríguez](https://github.com/Marienfer)
- [flavii](https://github.com/flavi13)
- [Pablo Alcolea Sesse](https://github.com/PabloAlcoleaSesse)
- [pinchiguillo](https://github.com/pinchiguillo)

## Licencia

[MIT](LICENSE). Puedes usar, modificar y distribuir el código si mantienes el aviso de autoría.
