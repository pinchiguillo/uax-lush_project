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
  semillas y en `localStorage` solo guarda notas, preferencias y organizaciones creadas.
- `src/consumers/fixtures`: semillas por dominio, serializables a JSON.
- `src/consumers/filters.ts`: filtros de las listas, sin dependencias de React.
- `src/consumers/organizationForm.ts`: validación del alta de organizaciones, sin React.
- `src/consumers/status.ts`: clases de los estados y qué factura cuenta como fallida.
- `src/types`: tipos compartidos.
- `src/guards.test.ts`: comprueba estas fronteras leyendo los ficheros del disco.
- `src/styles`: tokens y estilos del sistema de diseño.

## Variables de entorno

La plantilla es `example.env`. `VITE_APP_URL` es la URL de la app de clientes para
«Ir a la app» del menú de cuenta; sin valor, la opción no aparece. Vite la fija al
compilar: en local reinicia el servidor y en producción la pasa `make build` desde el
`.env` de la raíz.
