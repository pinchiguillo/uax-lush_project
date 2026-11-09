# Backoffice de Estiba

Aplicación interna del equipo de Estiba: React, TypeScript, Vite y React Router.
Las vistas no contienen datos: todos llegan por el consumer `src/consumers/backoffice.ts`,
que sirve las semillas de `src/consumers/fixtures` hasta que exista el backend de `backend/`.

```sh
npm run dev     # servidor de desarrollo
npm run lint    # oxlint
npm run build   # tsc y build de producción
npm test        # vitest
```

- `src/pages`: una pantalla por fichero. Su CSS va anidado en la clase raíz de la
  página, porque los CSS de las rutas cargadas se quedan en el documento.
- `src/components`: marco común y componentes `es-*` compartidos.
- `src/consumers/backoffice.ts`: estado y mutaciones. Es lo único que importa las
  semillas y en `localStorage` solo guarda notas, preferencias, organizaciones creadas y
  los cambios de organizaciones y personas.
- `src/consumers/fixtures`: semillas por dominio, serializables a JSON. Los UUID fijos
  de organizaciones y personas están en `fixtures/ids.ts`.
- `src/consumers/filters.ts`: filtros de las listas, sin dependencias de React.
- `src/consumers/organizationForm.ts`: validación del alta de organizaciones, sin React.
- `src/consumers/status.ts`: clases de los estados y qué factura cuenta como fallida.
- `src/types`: tipos compartidos.
- `src/guards.test.ts`: comprueba estas fronteras leyendo los ficheros del disco.
- `src/styles`: tokens y estilos del sistema de diseño.

## Rutas e identificadores

- Las organizaciones y las personas se identifican por UUID v4 (minúsculas, con
  guiones). El UUID es el `id`: enruta y relaciona (`orgId`, `personId`, claves de notas,
  perfiles y cambios). Las facturas se identifican por su `code`.
- Las rutas usan el UUID: `/organizations/:id`, `/organizations/:id/support/new` y
  `/billing?organization=<id>`. Un `:id` que no sea el UUID de una organización existente,
  tampoco un código `ORG-####`, muestra «No encontramos esta organización»; no hay
  redirecciones desde códigos.
- El `code` de la organización («ORG-0412») es solo para mostrar, buscar y exportar.
  Las altas reciben `id = crypto.randomUUID()` (con respaldo si no existe) y el siguiente
  `code`.
- Las semillas llevan UUID fijos escritos como literales, estables entre recargas y en
  los tests.
- La caché de `localStorage` usa la clave `estiba-backoffice-v3`. Si no hay v3 pero sí
  `estiba-backoffice-v2`, al arrancar se convierte (ids de semillas por su UUID, creadas
  con UUID nuevo y su código, ids de persona por su UUID), se guarda como v3 y se borra la
  v2. El script de `index.html` lee el tema de v3 y, si no existe, de v2.

## Variables de entorno

La plantilla es `example.env`. `VITE_APP_URL` es la URL de la app de clientes para
«Ir a la app» del menú de cuenta; sin valor, la opción no aparece. Vite la fija al
compilar: en local reinicia el servidor y en producción la pasa `make build` desde el
`.env` de la raíz.
