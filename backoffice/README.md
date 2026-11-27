# Backoffice de Estiba

Aplicación interna del equipo de Estiba: React, TypeScript, Vite y React Router.
Las vistas no contienen datos: todos llegan de la API del backoffice (`/api/backoffice/`,
contrato en `/api/schema`) a través de los consumers de `src/consumers`.

```sh
npm run dev     # servidor de desarrollo
npm run lint    # oxlint
npm run build   # tsc y build de producción
npm test        # vitest
```

- `src/pages`: una pantalla por fichero. Su CSS va anidado en la clase raíz de la
  página, porque los CSS de las rutas cargadas se quedan en el documento.
- `src/components`: marco común y componentes `es-*` compartidos.
- `src/consumers/http.ts`: único cliente HTTP. Lleva el Bearer, reintenta una vez el 409
  de interbloqueo, recorre las páginas (`apiAll`) y traduce los errores a `ApiError` con
  mensaje en castellano (`fieldErrors` los lleva a los campos de los formularios).
- `src/consumers/session.ts`: **provisional hasta #84**, que lo sustituye con las mismas
  firmas (`getAccessToken`, `onUnauthorized`, `logout`). Solo en desarrollo inicia sesión
  contra cognito-local; fuera de él no hay token.
- `src/consumers/adapters.ts`: funciones puras de la API a los tipos de las vistas
  (etiquetas, fechas, importes, frases de auditoría, MFA, invitaciones).
- `src/consumers/roles.ts`: `can(roles, acción)` y `useCan()`, con la matriz de permisos del
  backend. Las acciones que el rol no permite no se pintan; un 403 inesperado sale como
  aviso, sin romper la pantalla.
- `src/consumers/backoffice.ts`: store por recursos (`me`, `catalog`, `organizations`,
  `invoices`, `people`, `org:<id>`, `audit:<días>`...). `<Needs>` carga lo que falta con
  `ensure`, y las mutaciones hacen `upsert` con la respuesta e `invalidate` de lo auditado.
  El tema es lo único que guarda en `localStorage` (`estiba-backoffice-theme`).
- `src/consumers/fixtures`: datos de ejemplo **solo para tests** (`fixtureState()` siembra el
  store). Ningún fichero fuera de los tests los importa; `guards.test.ts` lo comprueba.
- `src/consumers/filters.ts`: filtros de las listas, sin dependencias de React.
- `src/consumers/organizationForm.ts`: validación del alta de organizaciones, sin React.
- `src/consumers/status.ts`: clases de los estados y qué factura cuenta como fallida.
- `src/types`: tipos compartidos.
- `src/guards.test.ts`: comprueba estas fronteras leyendo los ficheros del disco.
- `src/styles`: tokens y estilos del sistema de diseño.

## Rutas e identificadores

- Las organizaciones y las personas se identifican por UUID v4 (minúsculas, con
  guiones). El UUID es el `id`: enruta y relaciona (`orgId`, `personId`, claves de notas,
  perfiles y cambios). Las facturas también tienen `id` (UUID); su `code` es para mostrar.
- Las rutas usan el UUID: `/organizations/:id`, `/organizations/:id/support/new` y
  `/billing?organization=<id>`. Un `:id` que no sea el UUID de una organización existente,
  tampoco un código `ORG-####`, muestra «No encontramos esta organización»; no hay
  redirecciones desde códigos.
- El `code` de la organización («ORG-0412») es solo para mostrar, buscar y exportar.
- Los ids son los de la API. Los crea el servidor al dar de alta.
- Al arrancar se borran las claves `estiba-backoffice-v3` y `-v2`, que guardaban datos
  simulados. El script de `index.html` lee el tema de `estiba-backoffice-theme`.

## Variables de entorno

La plantilla es `example.env`. `VITE_APP_URL` es la URL de la app de clientes para
«Ir a la app» del menú de cuenta; sin valor, la opción no aparece. Vite la fija al
compilar: en local reinicia el servidor y en producción la pasa `make build` desde el
`.env` de la raíz.

## Probar en local

1. Añade a tu `backoffice/.env` (no se sube) `VITE_DEV_COGNITO_USERNAME` y
   `VITE_DEV_COGNITO_PASSWORD` con un usuario de cognito-local. No los pongas en
   `example.env` ni en ningún fichero versionado.
2. `make up` y abre `http://localhost:5191`. La primera vez sale «sin acceso»: ese primer
   403 de `/me` crea el usuario a partir del token.
3. Dale rol de staff: `grant_staff <email> admin` (con `--revoke` y los roles `support` o
   `billing` se ve qué botones desaparecen) y recarga.

Contra cognito-local, `reset-mfa`, `close-sessions` y `password-reset` responden 503.
El login de desarrollo solo existe con `import.meta.env.DEV`: `guards.test.ts` exige que
`dist/` no lo contenga.

## Lo que la API no da y se ha ocultado

Candidatos a un issue futuro; no se deja ningún hueco con «Sin datos».

- Cobros: tarjeta «Recuperado», política de reintentos y el «de 4». «Reintentar ahora»
  responde 501 (no se ha cobrado nada).
- Inicio: progreso de puesta en marcha y notas «hace un mes». La sesión de soporte activa
  solo aparece en la pestaña que la abrió, porque la API no lista sesiones.
- Ficha de organización: sector, artículos, estado y próxima factura del cobro, notas
  fijadas, y personas y última actividad por almacén.
- Personas: sesiones abiertas.
- Alta: nombre del administrador (solo el correo).
- Sesión de soporte: KPI de valor, contadores del menú y «Requiere atención».
- «Dar de baja»: la API no tiene baja.
