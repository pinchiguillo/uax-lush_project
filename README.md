# lush_project

Sistema de gestión de almacenes (Estiba) en un monorepo: tres frontends Vite + React +
TypeScript, una API Django con Django REST framework y la infraestructura para ejecutarlo todo
en local y desplegarlo.

- **`app/`**: la aplicación de los clientes. Inventario, lotes, recepciones, pedidos, traspasos,
  recuentos, plano del almacén e informes.
- **`backoffice/`**: la herramienta interna del equipo. Organizaciones, personas, facturación,
  soporte y auditoría.
- **`auth/`**: registro, inicio de sesión y recuperación de contraseña para las otras dos.
- **`backend/`**: la API que usan las tres.

Contenido: [Empezar](#empezar) · [Servicios](#servicios) · [Comandos](#comandos) ·
[Configuración](#configuración) · [Tests](#tests) · [Sesión y autenticación](#sesión-y-autenticación) ·
[API de la app](#api-de-la-app) · [API del backoffice](#api-del-backoffice) ·
[Funcionamiento de la API](#funcionamiento-de-la-api) · [Publicación](#publicación) ·
[Despliegue](#despliegue) · [Flujo de trabajo](#flujo-de-trabajo) · [Estructura](#estructura)

## Empezar

Hace falta Linux con `make`, Docker, `curl` y Node 24. Python no: la API corre en Docker. Para
desplegar, además, la CLI de AWS y Terraform.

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

## Servicios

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

## Comandos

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

## Configuración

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

**API.** En desarrollo las pone `infrastructure/compose.yml`; en producción, Terraform.

| Variable | Para qué |
|---|---|
| `DJANGO_DEBUG`, `DJANGO_SECRET_KEY`, `DJANGO_ALLOWED_HOSTS` | Básicas de Django. Sin `DEBUG`, la clave es obligatoria. |
| `POSTGRES_HOST`, `_PORT`, `_DB`, `_USER`, `_PASSWORD`, `_SSLMODE` | Base de datos. Sin `POSTGRES_HOST` se usa SQLite. `POSTGRES_SSLMODE` es `prefer` en local y `require` en producción. |
| `REDIS_URL` | Caché. Sin ella se usa la memoria del proceso. |
| `S3_ENDPOINT_URL`, `S3_PUBLIC_URL`, `S3_BUCKET`, `S3_REGION`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY` | Ficheros. Sin `S3_ENDPOINT_URL` se guardan en `backend/media/`. |
| `S3_SIGNING_ENDPOINT_URL` | Host con el que se firman las URLs, si el navegador no llega a `S3_ENDPOINT_URL`. |
| `COGNITO_ISSUER`, `COGNITO_APP_CLIENT_ID`, `COGNITO_JWKS_URL` | Validación de los tokens. Obligatorias sin `DEBUG`. |
| `COGNITO_ENDPOINT_URL`, `COGNITO_USER_POOL_ID`, `COGNITO_REGION` | Solo con un emulador: en AWS el pool y la región salen de `COGNITO_ISSUER`. |
| `CORS_ALLOWED_ORIGINS` | Orígenes de los frontends, separados por comas. Vacía = ninguno. |
| `APP_PUBLIC_URL` | URL de la app para los correos de invitación. |
| `APP_VERSION` | Lo que devuelve `/version`. |

## Tests

`make tests` levanta el stack si no lo está, pasa todos los tests y lo deja como estaba.

- **Frontends**: lint (oxlint), build y Vitest, con un smoke test contra el servidor. `app` y `auth`
  usan el Node del host; `backoffice`, su imagen de test.
- **Backend**: `ruff check`, `manage.py check` y `manage.py test`. Se ejecuta dos veces, en SQLite y
  contra el Postgres del stack, porque los bloqueos de fila y los triggers solo se prueban en Postgres.
- **Cognito**: al final, `accounts.test_cognito_live` pide un token real a cognito-local y lo valida.

El CI (`.github/workflows/tests.yml`) ejecuta `make tests` y `make audit` en cada PR y en cada push a
`develop` y `main`.

### Contra un servidor desplegado

`make remote-tests` lanza `backend/core/test_remote.py`: `/health`, `/version`, `/health/deep` y
`/api/me` sin token (401) y con él (200). Las credenciales van en variables del shell, nunca en un
fichero del repositorio:

```sh
export REMOTE_COGNITO_ENDPOINT=https://lush-cognito.routes.dcs.codes REMOTE_COGNITO_CLIENT_ID=<cliente del pool>
export REMOTE_TEST_USERNAME=<correo del usuario>
read -rsp "Contraseña: " REMOTE_TEST_PASSWORD && export REMOTE_TEST_PASSWORD
make remote-tests REMOTE_URL=https://lush-api.routes.dcs.codes
```

## Sesión y autenticación

Las cuentas viven en Cognito. `auth/` es la única que habla con él para iniciar sesión; `app` y
`backoffice` reciben un **id token** de 1 hora y lo mandan a la API como `Authorization: Bearer`.

1. Sin sesión, el frontend va a `${VITE_AUTH_URL}/login?return_to=<url>&state=<aleatorio>`.
2. `auth` vuelve con `return_to#id_token=<jwt>&state=<state>`. Solo acepta un `return_to` cuyo origen
   sea `VITE_APP_URL` o `VITE_BACKOFFICE_URL`.
3. El frontend comprueba el `state`, guarda el token en `sessionStorage` y limpia la URL.

El refresh token no sale del `localStorage` de `auth`. Los dos frontends comparten el mismo contrato
en `src/consumers/session.ts`: `getAccessToken()`, `onUnauthorized()` y `logout()`.

**Validación en la API** (`backend/accounts/`):

- Comprueba la firma RS256 contra el JWKS, el emisor, el cliente, la caducidad (con 30 s de margen) y
  que sea un token `access` o `id`.
- La persona se identifica por emisor + `sub`, **nunca** por el correo. El usuario de Django se crea en
  su primera petición.
- Un token no válido da **401**. Si no se puede descargar el JWKS, **503**: es un fallo de
  infraestructura, no del token. Las claves ya usadas siguen valiendo durante una caída.
- Cerrar sesión no anula los tokens ya emitidos: valen hasta que caducan.

**Requisitos del cliente del pool de producción**, que `infrastructure/terraform` no gestiona:
público (sin secreto), con `ALLOW_USER_PASSWORD_AUTH` y `ALLOW_REFRESH_TOKEN_AUTH` y con la revocación
de tokens activada. Sin eso el login falla en producción aunque en local funcione.

Para llamar a la API a mano, con el stack levantado:

```sh
TOKEN=$(curl -s http://localhost:9102/ \
  -H 'Content-Type: application/x-amz-json-1.1' \
  -H 'X-Amz-Target: AWSCognitoIdentityProviderService.InitiateAuth' \
  -d '{"AuthFlow":"USER_PASSWORD_AUTH","ClientId":"lushlocalclient00001","AuthParameters":{"USERNAME":"claude@lush.test","PASSWORD":"claude@1"}}' \
  | sed -nE 's/.*"AccessToken" *: *"([^"]+)".*/\1/p')

curl -s http://localhost:8100/api/me -H "Authorization: Bearer $TOKEN"
```

## API de la app

Vive en `/api/`. El contrato completo es el esquema OpenAPI de `GET /api/schema` (con token;
`?format=json` para JSON). Los recursos se identifican por `uuid` y las listas van paginadas con
`limit` y `offset`.

**Organización activa.** Cada petición lleva su uuid en `X-Organization`. Solo van sin ella `/api/me`,
`/api/organizations`, `/api/my-invitations` y `/api/schema`. Si falta o no es tuya, la respuesta es
**404**, igual que con un recurso ajeno o de un almacén que no ves: así no se revela qué existe.

**Conflictos.** Un 409 con «La operación ha chocado con otra; vuelve a intentarla.» es un interbloqueo
de la base de datos: se puede repetir la petición tal cual.

### Roles

Hay un rol en la organización y otro por almacén, que nunca supera al primero. El administrador de la
organización actúa en todos los almacenes. Orden: `VIEWER` < `OPERATOR` < `MANAGER` < `ADMINISTRATOR`.
La tabla indica el mínimo.

| Recurso | Leer | Escribir |
|---|---|---|
| Organización, ajustes, integraciones, miembros, cambios legales, exportaciones programadas, alta y baja de almacenes | miembro | `ADMINISTRATOR` de la organización |
| Invitaciones | `ADMINISTRATOR` de la organización | `ADMINISTRATOR` de la organización |
| Catálogo: categorías, proveedores, productos, lotes | miembro | `MANAGER` en la organización |
| Distribución (zonas, ubicaciones, muelles), políticas de stock, aprobar ajustes y recuentos | `VIEWER` en el almacén | `MANAGER` en el almacén |
| Traspasos: crear, editar, confirmar y cancelar | `VIEWER` en el almacén | `MANAGER` en el de origen |
| Traspasos: recoger (`pick-up`) | `VIEWER` en el almacén | `OPERATOR` en el de origen |
| Traspasos: recibir (`receive`) | `VIEWER` en el almacén | `OPERATOR` en el de destino |
| Entradas, salidas, reubicar, bloquear, proponer ajustes, recuentos, recepciones, pedidos y picking | `VIEWER` en el almacén | `OPERATOR` en el almacén |
| Stock, movimientos, alertas, auditoría y panel | `VIEWER` en el almacén | solo lectura |

Para dar el primer administrador a una organización que no tiene ninguno:
`python manage.py grant_org_admin <usuario> --organization <uuid>`.

### Planes

| Plan | Almacenes | Personas | Precio mensual (€) |
|---|---|---|---|
| `BASIC` (por defecto) | 1 | 5 | 49 |
| `PROFESSIONAL` | 3 | 10 | 149 |
| `ENTERPRISE` | 10 | 50 | 449 |

`GET /api/plan` devuelve los límites y el uso. Superarlos al crear un almacén o al invitar da un 400;
las invitaciones vigentes cuentan como personas.

### Lotes

- `POST /api/lots/fefo` retiene, por producto y almacén, el lote que caduca antes.
- `POST /api/lots/{uuid}/assign` retiene lo disponible de un lote, y
  `POST /api/lot-assignments/{uuid}/release` lo libera.
- `POST /api/lots/{uuid}/block` bloquea el lote en el almacén y libera sus retenciones.
- `POST /api/lots/{uuid}/withdraw` lo retira del stock (`MANAGER`). Falla si hay unidades reservadas.

### Imágenes

El logo y la foto de producto se suben como `multipart/form-data`, en el campo `file`: PNG, JPEG o
WEBP, hasta 2 MB y 4096 px por lado. El formato se decide por el contenido. La API devuelve URLs
firmadas que caducan en 1 hora.

## API del backoffice

Vive en `/api/backoffice/` y no usa `X-Organization`: el staff ve todas las organizaciones. Cada
cambio se guarda junto a su entrada de auditoría, con el motivo.

| Rol | Puede |
|---|---|
| Cualquiera de los tres | Leer, escribir notas y cambiar sus preferencias. |
| `support` | Acceso de las personas, reenvío de invitaciones y sesiones de soporte. |
| `billing` | Plan, datos de facturación, suspensión, facturas y cambios legales. |
| `admin` | Todo, incluidos el alta de organizaciones, el traspaso de gestor, la exportación y los secretos de las integraciones. |

Los roles se dan con `grant_staff <usuario|correo> <rol>` y se quitan añadiendo `--revoke`. La persona
tiene que haber entrado antes una vez. La matriz exacta es `RoleMatrixTests`, en
`backend/staff/tests/test_permissions.py`. Pantallas y estructura del frontend:
[backoffice/README.md](backoffice/README.md).

Limitaciones conocidas:

- Suspender una organización solo cambia su estado: no le bloquea la API de la app.
- El traspaso de gestor se pide y se cancela, pero nada lo completa al vencer el plazo.
- No hay pasarela de pagos: nadie crea facturas y `retry` responde 501.
- cognito-local no implementa lo que usan `close-sessions`, `reset-mfa` y `password-reset`: en
  desarrollo dan 503.

## Funcionamiento de la API

**Salud.** Los tres endpoints son públicos:

| Ruta | Qué comprueba |
|---|---|
| `/health` | Solo que el proceso responde. Es la del balanceador: una caída de Postgres o Redis no saca la API de servicio. |
| `/health/deep` | Postgres, Redis y el bucket. Da 503 si alguno falla. Para monitorización. |
| `/version` | La versión (`APP_VERSION`). |

**Límites.**

| Qué | Límite | Respuesta |
|---|---|---|
| Cuerpo de la petición | 1 MiB en JSON, 3 MiB en multipart | 413 |
| Escrituras | 300 por minuto y usuario | 429 |
| Invitaciones nuevas | 10 por minuto y usuario | 429 |
| `/health/deep` y `/version` | 30 por minuto e IP | 429 |
| Organizaciones que administra una persona | 10 | 400 |

Los contadores están en Redis; si no responde, la petición pasa.

**Caché.** Redis solo se usa como caché (panel y analítica, 2 minutos) y para esos contadores. Si cae,
la API lee de la base de datos. ElastiCache tiene que ir con el modo clúster desactivado.

**Servidor.** En producción, gunicorn con 3 procesos de 4 hilos. La API espera un único proxy delante
para saber la IP del cliente. Las migraciones se aplican al arrancar.

**Antes de aplicar `organizations/0004`** en una base con datos, comprueba que no haya `tax_id`
repetidos en `organizations_organizationsettings`: la migración falla si los hay.

## Publicación

La versión sale del fichero `VERSION` y es el tag de las imágenes (`RELEASE`). Un tag ya subido no se
reescribe: sube `VERSION` en cada release.

- **`make build`** crea `lush-backoffice:RELEASE` y `lush-backend:RELEASE`, y los estáticos de `app` y
  `auth` en `dist/`. Exige las seis `VITE_*` en el `.env` de la raíz.
- **`make audit`** ejecuta `npm audit` (falla con high o critical) y `pip-audit` (falla con cualquier
  vulnerabilidad, salvo las excepciones anotadas en el `Makefile`).
- **`make push`** pasa por `audit` y sube las imágenes a `PUBLISH_REGISTRY`. Vacío, no sube nada. En
  ECR hace login y crea los repositorios, con tags inmutables.
- **`make publish`** encadena `tests`, `build` y `push`.

### Imagen del backend

`backend/Dockerfile` tiene tres etapas: `build` (dependencias), `test` (la de `make tests`) y `prod`,
que corre como usuario sin privilegios y no lleva tests, pip, ruff ni ficheros `.env`.

Para ahorrar espacio, `prod` solo conserva las definiciones de boto3 de S3, Cognito y STS. **Si el
código llama a otro servicio de AWS**, añade su `COPY` en el `Dockerfile` y su cliente en
`make check-backend`: si no, falla en producción aunque en los tests funcione.

### Registry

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

## Despliegue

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

## Flujo de trabajo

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

## Estructura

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
.github/                      CI, plantillas y CODEOWNERS
.claude/                      skills, agentes y permisos de Claude Code
Makefile                      todos los comandos
VERSION                       versión de las imágenes
```
