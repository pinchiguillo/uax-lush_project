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
| `auth` | `auth/` | Vite + React + TS | 5192 | `AUTH_PORT` |
| `backend` | `backend/` | Django 6 + DRF, gunicorn | 8100 | `BACKOFFICE_API_PORT` |
| `gateway` | solo en `infrastructure/` | nginx, delante de la API | 8100 | `BACKOFFICE_API_PORT` |
| `postgres` | solo en `infrastructure/` | Postgres 17 | ninguno | sin publicar |
| `redis` | solo en `infrastructure/` | Valkey 8 | ninguno | sin publicar |
| `minio` | solo en `infrastructure/` | MinIO (como R2) | 9100 (S3), 9101 (consola) | `MINIO_PORT`, `MINIO_CONSOLE_PORT` |
| `cognito-local` | solo en `infrastructure/` | Emulador de Cognito | 9102 | `COGNITO_LOCAL_PORT` |

La API expone `GET /health` (estado ligero), `GET /health/deep` (comprueba Postgres, Redis y el bucket; 503 si alguno falla)
y `GET /version` (versión, de `APP_VERSION`), públicos los tres. Los healthchecks de compose y del ALB usan
`/health`, que no depende ni de la base de datos ni de Redis: una caída de cualquiera de las dos no saca la API del balanceador.
Los recursos de los modelos cuelgan de `/api/` (por ejemplo `GET /api/products`): exigen un
token de Cognito (`Authorization: Bearer`, ver más abajo), se identifican por `uuid`, se listan paginados (`?limit=` y `?offset=`) y los que solo
escribe el sistema (stock, movimientos, alertas, eventos de salida, usuarios y auditoría) son de
solo lectura.
Las plantillas de configuración son `example.env` (raíz, puertos y publicación),
`backend/example.env` (Django) e `infrastructure/example.env` (compose).
Los `.env` reales no van al repo; `make install` los crea desde las plantillas.

## Desarrollo local: `make`

| Objetivo | Qué hace |
|---|---|
| `make install` | Crea los `.env` que falten (raíz, apps, `infrastructure/`) y ejecuta `npm ci` en las apps. |
| `make up` | Levanta el stack de Docker (gateway, API, Postgres, Redis, MinIO y cognito-local) y las apps Vite en segundo plano. Logs y pids en `.logs/`. |
| `make down` | Para las apps y el stack de Docker. Los datos de Postgres se conservan en el volumen `pgdata`. |
| `make clear` | Vuelve a estado de fábrica: para todo, borra los `.env`, los volúmenes de Docker (datos de Postgres) y `.logs/`. Pide confirmación; `CONFIRM=yes` la salta. Después, `make install && make up`. |
| `make urls` | Lista las URLs de los servicios. |
| `make health` | Comprueba la salud del stack: el healthcheck de Docker de cada servicio (y que `minio-init` acabó bien) y una petición a cada URL publicada. Sale con error si algo falla. |
| `make update` | Para el stack, actualiza (git pull si es repo, `npm update` si no) y lo vuelve a levantar si estaba levantado. |
| `make seed EMAIL=<correo>` | Crea en el stack levantado una organización de demostración (plan Profesional, 2 almacenes, 8 productos con lotes, pedidos, recepciones, un traspaso y un recuento). `EMAIL` entra como administrador: si ya existe ese usuario, al instante; si no, con una invitación que se acepta en su primer acceso. Es idempotente: si la demo ya existe, no vuelve a sembrar datos, pero da acceso a `EMAIL` o le renueva la invitación si ha caducado (30 días). |
| `make tests` | Tests en contenedores (ver abajo). |

`make up` comprueba antes de arrancar que ningún puerto esté ocupado, y se niega
si dos servicios comparten puerto. La API corre en Docker, detrás del gateway nginx, junto
a Postgres, Redis, MinIO y cognito-local. Publican puerto (en `127.0.0.1`) el gateway, MinIO y
cognito-local; Postgres y Redis solo los alcanza la API. `make up` necesita `infrastructure/.env` (lo crea `make install`) con
`POSTGRES_PASSWORD`, `REDIS_PASSWORD` y `MINIO_ROOT_PASSWORD`. Las dos últimas, si faltan
o están vacías, las genera `make install` o `make up`; `POSTGRES_PASSWORD` no, porque
Postgres solo la lee al crear el volumen.

Si la API se cae con `password authentication failed`, la contraseña no coincide con la
del volumen `pgdata`: Postgres solo la lee al crear el volumen. Usa la original, o
borra el volumen si los datos de desarrollo no te importan: `make down` y después
`docker volume rm infrastructure_pgdata`.

### Tests

`make tests` construye la etapa `test` de cada proyecto y la ejecuta en un contenedor.
`app` y `auth` no tienen imagen: pasan lint, build y Vitest con el Node del host.

- **Vite** (`app`, `backoffice`, `auth`): lint, build y Vitest. Cada app tiene un test de
  render (`src/App.test.tsx`) y un smoke test contra el servidor (`tests/smoke.test.ts`).
- **Backend**: `ruff check`, `manage.py check` y `manage.py test`: tests unitarios de los endpoints
  y smoke tests contra `/health` y `/version` del servidor levantado.
  Los de almacenamiento (`core/test_storage.py`) suben, abren la URL pública y la firmada
  contra el MinIO del stack: reciben `MINIO_URL` y las credenciales de `infrastructure/.env`
  y se omiten si falta `MINIO_URL`.
  La suite del backend se ejecuta dos veces: en SQLite y contra el Postgres del stack (red `data`), donde
  corren los tests de bloqueo de filas y de triggers, que SQLite no admite.

Los smoke tests reciben `SMOKE_URL` y se omiten si no está definido. Si el stack no
está levantado entero, `make tests` lo levanta, ejecuta los tests y lo apaga aunque
fallen. Si ya estaba levantado, solo ejecuta los tests. Los contenedores usan
`--network host`, así que el flujo está pensado para Linux.

### Tests contra el servidor desplegado

`make remote-tests REMOTE_URL=https://lush-api.routes.dcs.codes` lanza desde local
`backend/core/test_remote.py` contra el servidor real: `/health`, `/version`, `/health/deep` (base
de datos, caché y almacenamiento), `/api/me` sin token (401) y `/api/me` con un token real de
Cognito (200). Sin `REMOTE_URL` se omiten. Las peticiones llevan User-Agent propio: Cloudflare
bloquea el de urllib.

El test con token usa un usuario del entorno, que se pasa por variables del shell y nunca va al
repositorio: uno dado de alta desde `auth` o el del seed (`infrastructure/terraform-v3/scripts/seed-floci.sh`).
En el entorno develop-floci, Cognito está publicado en `https://lush-cognito.routes.dcs.codes`
(ver el README de `infrastructure/terraform-v3`):

```bash
export REMOTE_COGNITO_ENDPOINT=https://lush-cognito.routes.dcs.codes REMOTE_COGNITO_CLIENT_ID=<client id del pool>
export REMOTE_TEST_USERNAME=<correo del usuario>
read -rsp "Contraseña: " REMOTE_TEST_PASSWORD && export REMOTE_TEST_PASSWORD
make remote-tests REMOTE_URL=https://lush-api.routes.dcs.codes
```

## Autenticación: Cognito (Bearer)

La API autentica cada petición con el token de Cognito (ADR-011, revisado en #54). El
mismo código vale para cognito-local en desarrollo y para el pool real en producción:
solo cambian las variables de entorno.

### El cambio del ADR-011

El ADR-011 elegía `SessionAuthentication` (sesión con cookie). En #54 se revisa: la API
acepta el token de Cognito **directamente como Bearer**, sin sesión. El motivo es que el
front usa Amplify (que ya adjunta el token) y que las tareas de Fargate escalan mejor sin
sesión compartida, y así se evita el baile de CSRF de una SPA. `SessionAuthentication`
sigue detrás solo porque la usan los tests con `force_login` (no hay admin ni login por
sesión); se prueba Cognito primero para que un 401 lleve `WWW-Authenticate: Bearer`. (La decisión se refleja
también en el comentario de `backend/config/settings.py`.)

El ADR-011 no está en este repositorio (vive en la documentación del proyecto): conviene
actualizarlo allí con esta revisión y con la ventana de revocación (ver más abajo).

### Variables

En desarrollo las inyecta `infrastructure/compose.yml` con los valores de cognito-local;
en producción apuntan al pool real y las pasa Terraform (`cognito_*` en `variables.tf`, como
`TF_VAR_cognito_*` en `make deploy`). `make deploy` se niega a empezar si falta alguna, antes
del push, y Terraform no les da valor por defecto y valida su formato. En Django son obligatorias sin `DEBUG`
(`ImproperlyConfigured` al arrancar, también si `COGNITO_JWKS_URL` no empieza por `http(s)://`).

| Variable | Para qué |
|---|---|
| `COGNITO_ISSUER` | `iss` que deben traer los tokens (la URL publicada del pool). |
| `COGNITO_APP_CLIENT_ID` | Cliente de la app: `client_id` del access token, `aud` del id token. |
| `COGNITO_JWKS_URL` | JWKS con las claves públicas para verificar la firma. |

### Flujo

El cliente manda `Authorization: Bearer <access token>`. La API
(`accounts/authentication.py` → `accounts/cognito.py`):

1. Verifica la firma **RS256** contra el JWKS con `jwt.PyJWKClient`. El JWKS se cachea en
   memoria; con el JWKS sano, un `kid` desconocido fuerza como mucho una recarga cada 30 s
   (cooldown), así que un token con un `kid` inventado no dispara una descarga por petición.
   Tras un fallo al descargarlo no se reintenta durante 5 s, así que con el JWKS caído un `kid`
   inventado no deja un worker esperando el timeout en cada petición. Las claves ya usadas
   se conservan, de modo que una caída del JWKS no afecta a los tokens con `kid` conocido.
   Recién rotada una clave, un token firmado con ella puede tardar hasta 30 s en aceptarse.
2. Comprueba `iss` (`COGNITO_ISSUER`), el cliente (`client_id`/`aud` = `COGNITO_APP_CLIENT_ID`),
   la caducidad (con un margen de reloj de 30 s) y el `token_use` (`access` o `id`).
3. Enlaza la identidad (`iss` + `sub`) con un `accounts.User`, y lo crea la primera vez.
   **Nunca** se enlaza por el correo: dos pools pueden repetir correo, el par issuer+sub no.

Un token inválido, caducado o de otro pool devuelve **401** con el formato de error de la
API (`{"detail": "<motivo>"}`) y la cabecera `WWW-Authenticate: Bearer`. Si el JWKS no se
puede cargar (fallo de red, una respuesta que no es un JWKS o una `COGNITO_JWKS_URL` mal puesta),
la API responde **503**, no 401: es un fallo de infraestructura, no un token malo. `/health` y `/version` son públicos y no pasan por esta autenticación.

**Revocación:** un access o id token sigue valiendo hasta su `exp` aunque se haga
`GlobalSignOut` o `RevokeToken` (el id token no se puede revocar). Es aceptable porque los
tokens de Cognito son de corta duración; la ventana es la mayor de las vidas del access token
y del id token configuradas en el pool (la API acepta los dos), más los 30 s de margen de reloj. Si hiciera falta revocar al instante, habría que consultar Cognito en cada petición.

### Cómo probarlo en local

- **Unitarios:** `make tests` ejecuta `backend/accounts/test_cognito.py`, que genera una clave
  RSA, la publica como JWKS simulado y firma los tokens en el propio test. Cubre la caché del
  JWKS (cooldown, recargas, rotación y caídas), la validación, el enlace y el 401/503. No
  necesita cognito-local.
- **Integración contra cognito-local:** `backend/accounts/test_cognito_live.py` pide un access
  token real a cognito-local y lo valida, para confirmar que el `iss` y el `client_id`
  configurados coinciden con lo que emite. `make tests` lo lanza dentro del contenedor de la API,
  donde están las `COGNITO_*`; fuera de él se omite. A mano, con el stack levantado:

  ```sh
  docker compose -f infrastructure/compose.yml exec api python manage.py test accounts.test_cognito_live --noinput
  ```
- **Manual contra cognito-local** (con `make up`): pide un token a cognito-local con la
  cuenta de prueba `claude@lush.test` y llama a la API por el gateway:

  ```sh
  TOKEN=$(curl -s http://localhost:9102/ \
    -H 'Content-Type: application/x-amz-json-1.1' \
    -H 'X-Amz-Target: AWSCognitoIdentityProviderService.InitiateAuth' \
    -d '{"AuthFlow":"USER_PASSWORD_AUTH","ClientId":"lushlocalclient00001","AuthParameters":{"USERNAME":"claude@lush.test","PASSWORD":"claude@1"}}' \
    | sed -nE 's/.*"AccessToken" *: *"([^"]+)".*/\1/p')

  curl -s http://localhost:8100/api/categories -H "Authorization: Bearer $TOKEN"
  ```

## API de la app

La API vive en `/api/` (a través del gateway, `http://localhost:8100/api/` en desarrollo). El contrato
completo es el esquema OpenAPI que genera drf-spectacular en `/api/schema` (hace falta sesión);
`manage.py spectacular --validate --fail-on-warn` lo comprueba y lo ejecuta `make tests`.

### Cabecera y 404

Cada petición lleva el token de Cognito (`Authorization: Bearer`) y la organización activa en
`X-Organization` (su uuid):

```sh
curl -H "Authorization: Bearer <access_token>" \
     -H "X-Organization: <uuid-de-la-organización>" \
     http://localhost:8100/api/warehouses
```

Si la cabecera falta, está mal formada o es de una organización de la que no se es miembro, la
respuesta es siempre un 404, para no revelar qué organizaciones existen. Lo mismo pasa con un
recurso de otra organización o de un almacén que la persona no ve. Sin sesión es un 401. Solo
`/api/me`, `/api/organizations`, `/api/my-invitations` y `/api/schema` van sin cabecera.

Un 409 con «The operation collided with another one; retry it.» significa que la base de datos
deshizo la petición por un interbloqueo o un fallo de serialización: se puede repetir tal cual.

### Conectar la app

La app (`:5190`) habla con esta API con la sesión real de auth (#84), sin datos de prueba:

1. `make up` levanta el stack y las apps Vite.
2. Abre http://localhost:5192 (auth) e inicia sesión con un usuario de cognito-local.
3. `make seed EMAIL=tu@correo` crea una organización de demostración (almacén, productos, lotes,
   pedidos...) con ese usuario como administrador. Es idempotente y solo sirve en desarrollo.
4. Abre http://localhost:5190: elige la organización y trabaja contra `http://localhost:8100/api/`.

Un almacén nuevo queda vacío: la app no crea zonas, ubicaciones ni muelles; en desarrollo los trae el seed.

### Plan y límites

`GET /api/plan` (cualquier miembro) devuelve `plan`, `status`, `trial_ends_on`, `price`, `max_warehouses`,
`max_people` y el uso actual (`warehouses`, `people`, `pending_invitations`). Los límites por plan:

| Plan | Almacenes | Personas | Precio |
|---|---|---|---|
| `BASIC` (por defecto) | 1 | 5 | 49 |
| `PROFESSIONAL` | 3 | 10 | 149 |
| `ENTERPRISE` | 10 | 50 | 449 |

Crear un almacén por encima del límite, o invitar cuando miembros más invitaciones vigentes lo alcanzan, da
un 400 con el `detail` «The plan's limit ... has been reached.».

### Lotes y retenciones

Todas reciben `{"warehouse": <uuid>}` salvo `fefo`, donde es opcional (sin él, todos los almacenes donde se
es `OPERATOR`):

- `POST /api/lots/{uuid}/assign`: retiene lo disponible del lote en el almacén (201, lista de retenciones).
- `POST /api/lots/fefo`: retiene, por producto y almacén, el lote que caduca antes (201). Un lote caducado
  o sin stock disponible no entra; si no hay nada que retener, 400.
- `POST /api/lots/{uuid}/block`: bloquea todas las filas del lote en el almacén y libera sus retenciones (`OPERATOR`).
- `POST /api/lots/{uuid}/withdraw`: retira del stock lo que queda, con un ajuste aprobado de motivo `EXPIRED`
  (`MANAGER`). Falla con 400 si hay unidades reservadas por pedidos o traspasos.
- `GET /api/lot-assignments`: retenciones (`uuid`, `stock_item`, `lot`, `warehouse`, `quantity`, `assigned_by`,
  `created_at`, `released_at`); `POST /api/lot-assignments/{uuid}/release` la libera (`OPERATOR`).

`AdjustmentReason` tiene un valor nuevo, `EXPIRED`.

### Informes

`GET /api/reports/analytics?days=7|30|90&warehouse=<uuid>` (por defecto 30 días; otro valor, 400) devuelve
`days`, `since`, `rotation_days`, `abc`, `shrinkage` (mermas por motivo y almacén: unidades y valor) y, por
almacén, `reception_delay_minutes`, `orders_shipped` y `shipped_per_day`. Se cachea 2 minutos.

### Campos nuevos

- Pedidos: `customer`, `carrier`, `service`, `notes`, `dock`, `shipped_at` (lo rellena el envío).
- Recepciones: `asn`, `carrier`, `received_at` y `received_by` (los rellena la confirmación).
- Productos: `units_per_pallet` y `unit_weight_kg` (mayor que cero).
- Traspasos: `instructions`, `created_by`, `created_at`.
- Recuentos: `counted_by`, `created_at`.
- Ajustes de la organización: `address_line2`, `billing_contact_name`; `country_code`, `legal_name` y
  `tax_id` son de solo lectura (cambian con una solicitud de cambio legal).
- Solicitudes de cambio legal: `proposed`. En `IDENTITY` son exactamente `{legal_name, tax_id}` (el NIF
  se valida); en `PRIVACY`, debe ir vacío. Solo una pendiente por organización y tipo.

### Roles

Hay un rol en la organización y otro por almacén. El del almacén nunca supera al de la
organización, y el administrador de la organización actúa en todos los almacenes. Orden:
`VIEWER` < `OPERATOR` < `MANAGER` < `ADMINISTRATOR`.

| Recurso | Leer | Escribir |
|---|---|---|
| Organización, ajustes generales, integraciones, miembros, solicitudes de cambio legal, exportaciones programadas, alta y baja o activar almacén | miembro (`VIEWER`) | `ADMINISTRATOR` de la organización |
| Invitaciones | `ADMINISTRATOR` de la organización | `ADMINISTRATOR` de la organización |
| Catálogo (categorías, proveedores, productos, lotes, foto) | miembro | `MANAGER` o más en la organización |
| Distribución (zonas, ubicaciones, muelles, `layout`, umbrales del almacén), políticas de stock, aprobar ajustes y recuentos (un ajuste propuesto por un `MANAGER` se aplica en el acto) | `VIEWER` en el almacén | `MANAGER` en el almacén |
| Traspasos: crear, editar, confirmar y cancelar | `VIEWER` en el almacén | `MANAGER` en el almacén de origen |
| Traspasos: recoger en origen (`pick-up`) | `VIEWER` en el almacén | `OPERATOR` en el almacén de origen |
| Traspasos: recibir (`receive`) | `VIEWER` en el almacén | `OPERATOR` en el almacén de destino |
| Entradas, salidas, reubicar, bloquear (ubicación, stock o lote), proponer ajuste, recuentos, recepciones, pedidos y picking | `VIEWER` en el almacén | `OPERATOR` en el almacén |
| Stock, movimientos, alertas, auditoría, panel (`/api/dashboard`) | `VIEWER` en el almacén (las filas sin almacén las ve cualquier miembro) | solo lectura |

Crear un traspaso exige ver también el almacén de destino. `/api/users` se sustituyó por
`/api/members`.

### Imágenes

El logo de la organización y la foto de un producto se suben como `multipart/form-data` (campo
`file`). Se aceptan PNG, JPEG y WEBP, hasta 2 MB y 4096 px por lado; el formato se decide por el
contenido, no por el nombre ni el `Content-Type`. La API devuelve una URL firmada que caduca
(1 hora). En desarrollo, `minio-init` deja el bucket con lectura pública (solo `s3:GetObject`):
cualquiera que conozca la clave de un objeto lo puede leer sin firma, así que no subas ahí nada
que no sea público.

### Variables

| Variable | Para qué |
|---|---|
| `CORS_ALLOWED_ORIGINS` | Orígenes de los front que pueden llamar a la API, separados por comas. Vacía = ninguno. Sin credenciales: la API usa Bearer. |
| `APP_PUBLIC_URL` | URL pública de la app, para el enlace de los correos de invitación. |

En desarrollo las fija `infrastructure/compose.yml`; la plantilla de las demás está en `backend/example.env`.

### Primer administrador

Los datos migrados caen en la «Organización por defecto» y nadie la administra. Para hacer
administrador de una organización (`--organization` es obligatorio) a un usuario que ya existe:

```sh
python manage.py grant_org_admin <usuario> --organization <uuid>
```

### Migraciones

Antes de aplicar `organizations/0004` (NIF único por organización) comprueba que no haya
`tax_id` no vacíos repetidos en `OrganizationSettings`; si los hay, la migración falla:

```sql
SELECT tax_id, count(*) FROM organizations_organizationsettings
WHERE tax_id <> '' GROUP BY tax_id HAVING count(*) > 1;
```

## API del backoffice (`/api/backoffice/`)

La API que usa `backoffice/` vive bajo `/api/backoffice/` y su contrato es el esquema OpenAPI
de `GET /api/schema`, generado por drf-spectacular. El esquema se pide con token como el resto
de `/api/` (`?format=json` para JSON) y un test comprueba que sea válido y no genere avisos.
Solo el staff recibe la parte de `/api/backoffice/`: a una persona de un cliente se le sirve
el esquema sin ella (`common/schema.py`).

### Roles de staff

Cada endpoint exige un rol de staff (`backend/common/permissions.py`), así que queda cerrado
por defecto. Sin token la respuesta es 401, y con un usuario sin rol (cualquier cuenta de
Cognito que no sea staff), 403. Los roles son grupos de Django:

| Rol | Puede |
| --- | --- |
| Cualquiera de los tres | Leer el backoffice (salvo la vista `client` de una sesión de soporte), escribir notas y cambiar sus preferencias (`/me`). |
| `staff:support` | Acciones sobre el acceso de las personas, reenvío de invitaciones y sesiones de soporte (también su vista `client`). |
| `staff:billing` | Plan, datos de facturación, suspensión, reintento de facturas y aprobar o rechazar cambios legales. |
| `staff:admin` | Todo: también el alta de organizaciones, el traspaso de gestor, la exportación y `secret-ref` de las integraciones. |

La tabla exacta (cada escritura con sus roles) es `RoleMatrixTests` en
`backend/staff/tests/test_permissions.py`, que falla si aparece una escritura sin fila.

No hay admin de Django: los roles se dan y se quitan con un comando, y cada cambio queda en la
auditoría. El usuario existe en Django desde su primera petición con token; su `username` es
el del token de Cognito. Un argumento con `@` se busca solo por email (el verificado en Cognito),
nunca por `username`, que lo elige quien se registra. En desarrollo:

```sh
docker compose -f infrastructure/compose.yml exec api python manage.py grant_staff <username|email> admin
docker compose -f infrastructure/compose.yml exec api python manage.py grant_staff <username|email> admin --revoke
```

En producción, con una tarea puntual de ECS sobre la misma definición de la API (no hace falta
abrir ECS Exec). La persona tiene que haber entrado antes una vez con su token:

```sh
aws ecs run-task --cluster <cluster> --launch-type FARGATE --task-definition <proyecto>-backend \
  --network-configuration 'awsvpcConfiguration={subnets=[<subred privada>],securityGroups=[<sg de la API>]}' \
  --overrides '{"containerOverrides":[{"name":"backend","command":["python","manage.py","grant_staff","<usuario>","admin"]}]}'
```

### Acciones sobre las cuentas de Cognito

Las acciones del staff sobre personas usan la API Admin de Cognito (`backend/accounts/cognito_admin.py`):

- En producción, la API usa el rol IAM de la tarea (`aws_iam_role.task` en `ecs.tf`), con
  permisos solo sobre el pool de la app. El pool y la región salen de `COGNITO_ISSUER`.
- En desarrollo, la API habla con cognito-local (`COGNITO_ENDPOINT_URL`) con unas credenciales
  ficticias que no son secretos.

Si Cognito falla, la respuesta es 503 y no se guarda nada en la API (ni el cambio ni su
auditoría). En `reset-mfa`, que hace dos llamadas, puede quedar aplicada la primera, que es
cerrar las sesiones. Una persona sin cuenta en el pool da 409, y las cuentas del staff no se
gestionan desde aquí (también 409).

Limitaciones:
- cognito-local no implementa `AdminUserGlobalSignOut`, `AdminSetUserMFAPreference` ni
  `AdminResetUserPassword`. En desarrollo, `close-sessions`, `reset-mfa` y `password-reset`
  dan 503, y solo se prueban con Cognito simulado.
- `close-sessions` invalida los refresh tokens. Los access tokens siguen valiendo hasta su
  `exp`, porque la API los valida en local; ver «Revocación».

### Recursos

El staff ve todas las organizaciones: el backoffice no usa `X-Organization` ni el aislamiento
de la API de la app. Cada cambio se guarda en la misma transacción que su entrada de
auditoría, con el motivo que da el staff (`AuditLog.reason`).

| Ruta | Qué hace |
| --- | --- |
| `me`, `catalog`, `dashboard` | Perfil, roles y preferencias del staff; planes y provincias; totales de la cartera. |
| `organizations` | Lista con uso del plan y filtros, detalle, alta (con la invitación del administrador), `plan`, `billing-details` (sobre `OrganizationSettings`, con `version`), `owner-transfer`, `suspend`, `export` y `notes`. |
| `people` | Personas de los clientes y acciones sobre su acceso (`reset-mfa`, `close-sessions`, `password-reset`, `block`, `unblock`). |
| `invitations`, `legal-change-requests` | Invitaciones pendientes y su reenvío; cambios de datos legales que pide la app. |
| `invoices` | Facturas. `retry` responde 501 mientras no haya pasarela de pagos: no cobra nada. |
| `support-sessions` | Sesión de solo lectura con motivo y caducidad; `client` muestra lo que ve esa persona. |
| `audit-events` | Toda la auditoría, con tipo, ticket (`SOP-####` al inicio del motivo) y filtros. |
| `channel-connections` | Integraciones de los clientes. `secret-ref` (admin) fija la variable de entorno con su secreto, que tiene que empezar por `CHANNEL_SECRET_`. La app no la escribe ni la ve: solo recibe `secret_configured`. |

Los valores van en inglés y sin formato (`TRIAL`, `PAYMENT_FAILED`, fechas ISO); las etiquetas
en castellano las pone el frontend. La exportación es síncrona, sale de una sola instantánea
de la base de datos y se descarga en la propia respuesta (JSON): no se guarda en el bucket de
ficheros, que es de lectura pública.

Lo que el prototipo del backoffice muestra y la API todavía no da (#25 lo oculta o lo deja
vacío):
- Suspender solo cambia el estado de la cuenta: todavía no bloquea la API de la app.
- El traspaso de gestor se pide y se cancela, pero nada lo completa al vencer el plazo.
- Facturas: no hay pasarela de pagos, así que nadie las crea ni hay fecha de cobro (el
  «recuperado» del mes).
- Notas fijadas, progreso de la puesta en marcha de las pruebas (`steps`) y nombre del
  administrador en el alta (la invitación es solo por correo).
- Número de sesiones abiertas de una persona: Cognito no lo da, así que `close-sessions` se
  ofrece siempre.
- Las búsquedas `q` distinguen tildes (el frontend las quita): haría falta `unaccent` en Postgres.

## Inicio de sesión de los frontends (#84)

`auth/` habla con Cognito con `fetch` (API JSON de Cognito, sin Amplify): `InitiateAuth`
(`USER_PASSWORD_AUTH` y `REFRESH_TOKEN_AUTH`), `RespondToAuthChallenge`, `ForgotPassword`,
`ConfirmForgotPassword`, `SignUp`, `ConfirmSignUp` y `RevokeToken`. El refresh token no sale
del `localStorage` de auth (5192); app y backoffice solo reciben el **id token** (1 h), que es
el `Authorization: Bearer` de la API (trae `email` y `email_verified`).

Contrato, idéntico en `app/src/consumers/session.ts` y `backoffice/src/consumers/session.ts`:

```ts
/** Id token para `Authorization: Bearer`. Si falta o le quedan menos de 60 s, redirige a auth y la promesa no se resuelve. */
export function getAccessToken(): Promise<string>;
/** Ante un 401: borra el token y redirige a auth. Si el token llegó hace menos de 10 s, lanza Error('No se ha podido validar la sesión'). Un 503 no es de sesión. */
export function onUnauthorized(): void;
/** Borra el token y va a `${AUTH_URL}/logout?return_to=<origen>`. */
export function logout(): void;
```

Entrega: el frontend va a `${VITE_AUTH_URL}/login?return_to=<origen+ruta>&state=<aleatorio>`;
auth solo acepta un `return_to` cuyo origen sea `VITE_APP_URL` o `VITE_BACKOFFICE_URL`, y vuelve con
`return_to#id_token=<jwt>&state=<state>`. El frontend comprueba el `state`, guarda el token en
`sessionStorage` y limpia el fragmento.

Variables (todas públicas, las fija Vite al compilar; plantillas en el `example.env` de cada proyecto):

| Proyecto | Variables |
|---|---|
| `auth` | `VITE_COGNITO_ENDPOINT`, `VITE_COGNITO_CLIENT_ID`, `VITE_APP_URL`, `VITE_BACKOFFICE_URL` |
| `app`, `backoffice` | `VITE_AUTH_URL`, `VITE_API_URL` |

`make build` las toma del `.env` de la raíz y falla si faltan `VITE_AUTH_URL`, `VITE_API_URL`,
`VITE_APP_URL`, `VITE_BACKOFFICE_URL`, `VITE_COGNITO_ENDPOINT` o `VITE_COGNITO_CLIENT_ID`. Por ahora la UI sigue mostrando los datos
de prueba hasta que #85 y #86 lean `/api/me` y `/api/backoffice/me`.

Requisitos del cliente del pool real (Terraform no lo gestiona): cliente **público** (sin
secreto), con `ALLOW_USER_PASSWORD_AUTH` y `ALLOW_REFRESH_TOKEN_AUTH` y la revocación de tokens
activada. Se comprueba con `aws cognito-idp describe-user-pool-client`. Si solo admite SRP o tiene
secreto, el login falla en producción aunque en desarrollo funcione.

## Publicación: `make build`, `audit`, `push`, `publish`

- **`make build`**: construye la etapa `prod` de cada proyecto como `lush-<servicio>:RELEASE`.
  `app` y `auth` no tienen imagen: se compilan a estáticos en `dist/`. Para ello `make build`
  exige `VITE_AUTH_URL`, `VITE_COGNITO_ENDPOINT` y `VITE_COGNITO_CLIENT_ID` en el `.env` de la raíz
  (valores públicos; ver «Inicio de sesión de los frontends»).
  Las apps Vite son nginx sin privilegios (puerto 8080, fallback de SPA) con los
  estáticos de `dist`. El backend es gunicorn como usuario sin privilegios, con
  healthcheck sobre `/health`.
- **`make build-backend`** y **`make check-backend`**: construyen solo la imagen del backend y
  comprueban que arranca y que no lleva tests ni ficheros `.env`. El CI los ejecuta en `main`.
- **`make scan-backend`** y **`make push-backend`**: analizan la imagen del backend con Trivy (falla con
  high o critical; informe en `.logs/trivy-backend.txt`) y, si pasa, la suben a `PUBLISH_REGISTRY`.
  Un tag ya subido no se reescribe.
- **`make audit`**: `npm audit --omit=dev --audit-level=high` en las apps y `pip-audit`
  sobre `requirements.txt` del backend, todo en contenedores. Falla con
  vulnerabilidades high o critical (y `pip-audit` con cualquiera).
- **`make push`**: pasa siempre por `audit`. Si `PUBLISH_REGISTRY` está vacío, no sube
  nada. Si tiene valor, etiqueta y sube las imágenes; si el registro es ECR, hace login
  y crea los repositorios `lush-<servicio>` con tags inmutables y escaneo al subir.
- **`make publish`**: `tests` → `build` → `push`.

### Imagen de producción del backend

`backend/Dockerfile` tiene tres etapas: `build` (instala las dependencias en un venv), `test` (le añade
ruff, el código y los tests; es la que usa `make tests`) y `prod`, la que se despliega. `prod` parte de
`python:3.14-alpine` y solo lleva lo que hace falta para servir: ocupa 226 MB (antes, 430 MB).

| Fuera de `prod` | Dónde se decide |
| --- | --- |
| Tests, `bench/`, `ruff.toml` y `requirements.txt` | `--exclude` del `COPY` del código |
| pip y ruff | El venv se crea sin pip, el pip de la base se desinstala y ruff solo se instala en `test` |
| Traducciones que no son español ni inglés | `--exclude` del `COPY` del venv |
| Servicios de AWS que no se usan | `--exclude` de `botocore/data` en el `COPY` del venv |
| Ficheros de entorno (`.env`, `*.env`...) | `backend/.dockerignore` |

**Servicios de AWS.** boto3 trae un fichero de definición por cada servicio de AWS y la imagen solo conserva
los de S3 (que también sirve para R2), Cognito y STS. No tiene que ver con la configuración: el bucket,
el pool y las credenciales siguen llegando por variables de entorno desde Terraform, y cambiarlos no toca
la imagen. Postgres y Redis no pasan por boto3. Solo si el código llama a un servicio nuevo (por ejemplo,
`boto3.client("sqs")`) hay que añadir su `COPY` en el `Dockerfile` y su cliente en `make check-backend`;
sin eso la llamada falla en producción, aunque en desarrollo y en los tests funcione.

**CI.** El job `imagen` de `.github/workflows/tests.yml` corre en `main` y en los PR hacia `main`, si
antes pasan los tests (con ruff) y la auditoría: construye la imagen, comprueba que arranca y la analiza
con Trivy. El informe queda como artefacto `trivy-backend` de la ejecución.

**Registry.** Con el push a `main`, y solo si el análisis pasa, la imagen se sube a GHCR como
`ghcr.io/pinchiguillo/lush-backend:<VERSION>`, con el `GITHUB_TOKEN` del workflow (sin secretos propios).
El paquete es privado, como el repositorio. Si el tag ya existe no se reescribe: para publicar otra
imagen hay que subir `VERSION`. Para descargarla desde otra máquina (el servidor de despliegue), hace
falta un token de GitHub con `read:packages`:
`echo <token> | docker login ghcr.io -u <usuario> --password-stdin` y
`docker pull ghcr.io/pinchiguillo/lush-backend:<VERSION>`.

**Lint.** Las reglas de ruff están en `backend/ruff.toml` y se aplican en `make tests`, también en los PR
a `develop`.

### Versión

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
antes del primer despliegue, y estas variables, que el Makefile no pasa y van como `TF_VAR_*`.
Salvo el certificado (la última, ver abajo), `make deploy` se niega a empezar si falta alguna:

| Variable | Qué es |
|---|---|
| `TF_VAR_cognito_issuer`, `TF_VAR_cognito_app_client_id`, `TF_VAR_cognito_jwks_url` | El pool de Cognito. |
| `TF_VAR_s3_endpoint_url`, `TF_VAR_s3_bucket`, `TF_VAR_s3_public_url` | El bucket de Cloudflare R2: endpoint de su API S3, nombre y URL pública. |
| `TF_VAR_s3_credentials_secret_arn` | ARN completo del secreto con el token de R2 (abajo). |
| `TF_VAR_cors_allowed_origins` | Orígenes de los front separados por comas: `https://app.ejemplo.com,https://backoffice.ejemplo.com`. |
| `TF_VAR_app_public_url` | URL pública de la app, la del enlace de los correos de invitación. |
| `TF_VAR_allowed_hosts` | Dominios públicos de la API separados por comas (`ALLOWED_HOSTS`), sin esquema, puerto ni ruta: `api.ejemplo.com`. 127.0.0.1 y el DNS del ALB se añaden solos. |
| `TF_VAR_certificate_arn` | ARN de un certificado ACM. Opcional para `make deploy` (no lo comprueba), pero necesario para servir HTTPS: con él el ALB sirve HTTPS y redirige HTTP. En `prod` es obligatorio, pero lo exige Terraform (precondición del ALB, falla en el `apply`), no `make deploy`. |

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
TF_VAR_allowed_hosts=<dominio-público-de-la-api> \
TF_VAR_certificate_arn=<arn-del-certificado> \
make deploy TF_STATE_BUCKET=mi-bucket-de-estado PUBLISH_REGISTRY=<cuenta>.dkr.ecr.eu-west-1.amazonaws.com
```

El token de R2 no pasa por Terraform: se crea una vez, antes del primer despliegue, en
Secrets Manager y con la clave de cifrado por defecto (con una clave KMS propia, la tarea no
podría leerlo). El token es de la API S3 de R2, con lectura y escritura de objetos en el bucket:

```sh
aws secretsmanager create-secret --region eu-west-1 --name lush-prod/r2-credentials \
  --secret-string '{"access_key_id":"<id>","secret_access_key":"<secreto>"}'
```

El `ARN` que devuelve es el de `TF_VAR_s3_credentials_secret_arn`. En el plan, Terraform lee
los metadatos del secreto (no su valor) y falla si no existe o si usa otra clave de cifrado;
para eso, quien despliega necesita `secretsmanager:DescribeSecret`. Para rotarlo, se cambia el
valor del secreto y se fuerza un despliegue nuevo del servicio: las tareas leen los secretos al
arrancar.

## Infraestructura

### Desarrollo: `infrastructure/compose.yml`

A la API solo se llega por el gateway. Dos redes:

| Red | Interna | Servicios |
|---|---|---|
| `edge` | no | `gateway`, `api`, `minio`, `minio-init`, `cognito-local` |
| `data` | sí | `api`, `postgres`, `redis` |

- `gateway`: nginx (`infrastructure/nginx/dev.conf`), la única entrada a la API,
  publicada en `127.0.0.1:API_PORT`. No está en `data`, así que no llega a Postgres ni
  a Redis. En producción hará este papel cloudflared.
- `api`: el backend con `Dockerfile.dev`, con `../backend` montado en `/app`
  y el runserver recargando al guardar. Es el único puente entre `edge` y `data`, y
  sale a internet, como en producción con el NAT. Recibe `POSTGRES_*`, `REDIS_URL`, `S3_*` y `COGNITO_*`.
- `postgres`: Postgres 17 con volumen propio (`pgdata`). En producción, RDS.
- `redis`: Valkey 8 con contraseña y sin persistencia. En producción, ElastiCache
  (Valkey), con `rediss://` y token en `REDIS_URL`. Django lo usa solo como caché (`CACHES`);
  las sesiones siguen en Postgres, así que una caída de Redis no las afecta.
  Sin `REDIS_URL`, la caché es la memoria del proceso. ElastiCache tiene que ir con el
  modo clúster desactivado (la caché de Django no habla Redis Cluster, así que Serverless
  no sirve), y el token va url-encoded dentro de la URL.
  Las lecturas cacheadas pasan por `common.cache.get_or_set`: si Redis no responde, leen de
  la base de datos (con un aviso en el log) en vez de dar 500, y el proceso deja de probar
  Redis durante 30 s. Hoy lo usan el panel y la analítica (2 min). Las listas de
  `products` y `locations` no se cachean: con 50 000 productos el `COUNT` de la paginación
  no compensa (medición en #63; se repite con `backend/bench/seed.py`). A partir de unos
  200 000 por organización sí empezaría a compensar.
- `minio`: almacenamiento S3 con volumen propio (`miniodata`), como sustituto de
  Cloudflare R2, publicado en `127.0.0.1:MINIO_PORT` (S3) y `MINIO_CONSOLE_PORT` (consola). `minio-init` crea el bucket `S3_BUCKET` al levantar y lo deja de
  lectura pública por objeto, sin listado, como un bucket público de R2. La API sube
  por `S3_ENDPOINT_URL` (interno) y los objetos públicos se sirven en `S3_PUBLIC_URL`.
  Django lo usa como almacenamiento por defecto (`STORAGES`, django-storages) con región `auto` y firma v4,
  como pide R2. Las URLs firmadas (`common.storage.signed_url`) se firman contra
  `S3_SIGNING_ENDPOINT_URL` (`localhost:MINIO_PORT`): la firma incluye el host y el navegador no llega a
  `minio:9000`. En R2 no hace falta, porque el endpoint ya es público. Sin `S3_ENDPOINT_URL`, los ficheros van
  a `backend/media/`.
- `cognito-local`: emulador del user pool, publicado en `127.0.0.1:COGNITO_LOCAL_PORT`,
  con el pool `local_lush` y una cuenta de prueba sembrados. Detalles en `infrastructure/cognito-local/README.md`.

#### Conexión de la API con Postgres

Django usa Postgres si existe `POSTGRES_HOST` y SQLite si no (solo para correr sin Docker).

| Variable | Por defecto | Para qué |
|---|---|---|
| `POSTGRES_HOST` | (vacía: SQLite) | Servidor. En el compose, `postgres`; en producción, el endpoint de RDS |
| `POSTGRES_PORT` | `5432` | Puerto |
| `POSTGRES_DB` | `backoffice` | Nombre de la base de datos |
| `POSTGRES_USER` | `backoffice` | Usuario |
| `POSTGRES_PASSWORD` | (obligatoria en el compose) | Contraseña |
| `POSTGRES_SSLMODE` | `prefer` | TLS. `prefer` en local; `require` en producción (`verify-full` necesitaría el certificado raíz de RDS) |

- `/health` es ligero y no toca la base de datos: responde `200` con `{"status": "ok"}`. Lo
  consultan el balanceador y el healthcheck de la imagen, así que un failover o reinicio de RDS
  no saca todas las tareas a la vez. Lo contesta un middleware (`core/middleware.py`) antes que
  el resto, sin validar el `Host`: el ALB lo pide con la IP privada de la tarea, que no está en
  `ALLOWED_HOSTS`, y Django le daría 400. Las demás rutas siguen validando el `Host`.
  `/health/deep` sí hace un `SELECT 1` y responde `503` con
  `{"status": "error", "checks": {"database": "error", "cache": "ok"}}` si la base de datos no
  contesta (sin detalles del error); es para monitorización, no para el balanceador. Es anónimo,
  así que cada proceso reutiliza su resultado 5 s y hay un límite de 30 peticiones por minuto y
  por IP (`/version` lleva el mismo límite).
- Límites de la API (`backend/common/limits.py` y `common/throttling.py`):
  - Cuerpo de la petición: 1 MiB en JSON y 3 MiB en multipart (las imágenes pesan hasta 2 MB).
    Más es `413`, por `Content-Length` y contando los bytes reales.
  - Escrituras (POST, PUT, PATCH, DELETE): 300 por minuto y usuario; más es `429`. Las lecturas no
    cuentan. Crear invitaciones tiene además un límite de 10 por minuto.
  - `GET /api/me` devuelve como mucho 20 invitaciones pendientes, más `pending_invitations_total` y
    `pending_invitations_has_more`; el resto se pide, paginado, en `GET /api/my-invitations`.
  - Cada usuario puede administrar hasta 10 organizaciones a la vez (las que dejó de administrar
    no cuentan).
  - Los contadores viven en Redis. Si Redis no responde, la petición pasa: un Redis caído no debe
    dejar a nadie sin poder escribir.
  - La IP del cliente es la última de `X-Forwarded-For` (`NUM_PROXIES = 1`): detrás del ALB y del
    nginx del gateway hay un solo proxy que la añade.
- En ECS la task definition no define `healthCheck`, así que ECS ignora el `HEALTHCHECK` de la
  imagen y solo cuenta el del ALB; el de la imagen sirve en local (compose) y con `docker run`.
- `connect_timeout` es de 2 s, por debajo del timeout del healthcheck, para que una base de
  datos que no responde no deje colgada la comprobación.
- `CONN_MAX_AGE=60`: conexiones persistentes de 60 s. Con 3 workers por tarea de ECS
  evitan un handshake (y TLS) por petición sin acercarse al límite de conexiones de RDS, y
  son lo bastante cortas para que un reinicio o failover de RDS no deje conexiones muertas
  durante mucho tiempo.
- `CONN_HEALTH_CHECKS=True`: antes de reutilizar una conexión se comprueba que sigue viva;
  si RDS la cortó, Django abre otra en vez de devolver un 500.

`make up` lo levanta junto a las apps, y `make down` lo baja. `make install` crea
`infrastructure/.env` desde `infrastructure/example.env`: revisa las contraseñas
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
- **Caché**: ElastiCache con Valkey 8 en subredes privadas, modo clúster desactivado (la
  caché de Django no habla Redis Cluster), TLS y token de autenticación. La réplica en otra
  zona con failover automático (`redis_multi_az`) está desactivada por defecto (cara para un
  proyecto de clase); se activa poniéndola a true. Sin snapshots: es solo caché.
- **Ficheros**: Cloudflare R2 por su API S3. El bucket no lo gestiona Terraform; la tarea
  recibe su endpoint, nombre y URL pública (`S3_*`), y el token como secreto.
- **Front**: la API recibe los orígenes de los front para CORS (`CORS_ALLOWED_ORIGINS`) y la
  URL de la app para los correos (`APP_PUBLIC_URL`).
- **Secretos**: en Secrets Manager, inyectados como secretos en el contenedor; nunca van en
  la imagen ni en el repo. `DJANGO_SECRET_KEY` y `REDIS_URL` (con el token de Valkey) los
  genera Terraform, así que su valor queda también en el estado (cifrado en S3). El token de
  R2 lo crea quien despliega y Terraform solo conoce su ARN.
- **Seguridad de red**: la base solo admite el puerto 5432 y Valkey el 6379, en los dos casos
  solo desde el security group de las tareas; las tareas solo admiten el 8000 desde el ALB.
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

```
app/                  frontend Vite (Dockerfile con etapas deps, test, build, prod)
backoffice/           frontend Vite de back office (misma estructura)
auth/                 frontend Vite de autenticación (sin Dockerfile: estáticos en dist/)
backend/              API Django + DRF (Dockerfile con etapas build, test, prod)
infrastructure/       compose de desarrollo y Terraform de producción
Makefile              todos los flujos anteriores
example.env           puertos y PUBLISH_REGISTRY
VERSION               versión de las imágenes (RELEASE)
```
