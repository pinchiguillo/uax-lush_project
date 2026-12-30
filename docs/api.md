# API de Lush Project

Referencia de la API de `backend/`: sesión, contratos, límites y variables. Para instalar y
desplegar el proyecto, ver el [README](../README.md).

Contenido: [Sesión y autenticación](#sesión-y-autenticación) · [API de la app](#api-de-la-app) ·
[API del backoffice](#api-del-backoffice) · [Funcionamiento](#funcionamiento) ·
[Variables de entorno](#variables-de-entorno)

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
[backoffice/README.md](../backoffice/README.md).

Limitaciones conocidas:

- Suspender una organización solo cambia su estado: no le bloquea la API de la app.
- El traspaso de gestor se pide y se cancela, pero nada lo completa al vencer el plazo.
- No hay pasarela de pagos: nadie crea facturas y `retry` responde 501.
- cognito-local no implementa lo que usan `close-sessions`, `reset-mfa` y `password-reset`: en
  desarrollo dan 503.

## Funcionamiento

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

## Variables de entorno

En desarrollo las pone `infrastructure/compose.yml`; en producción, Terraform.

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
