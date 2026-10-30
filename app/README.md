# App de almacenes

```sh
npm ci
npm run dev
npm run build
npm run lint
npm test
npm run test:e2e
```

Las pruebas E2E arrancan App y Backoffice; instala las dependencias en ambos.
`CHROME_PATH` permite usar un Chrome instalado en el equipo.

## Consumers

`src/consumers/warehouse.ts` expone una instantánea reactiva y transacciones
asíncronas. Las pantallas consumen esta interfaz; los datos iniciales viven en
`src/consumers/fixtures/` y no se importan desde las páginas.

Las mutaciones validan y trabajan sobre una copia: stock y movimiento se publican
juntos, después de guardar correctamente en `localStorage` (`estiba-warehouse-v1`).
Los errores no publican cambios parciales. Al recargar se recupera el estado.
Eliminar esa clave restablece los datos iniciales. No hay sincronización entre
navegadores ni conexión a una API de producción.

Flujos implementados: alta e importación JSON de artículos, ajuste de stock,
registro de movimientos y reubicación completa, recepción, etapas de expedición,
reserva, recogida y recepción de traspasos, asignación/bloqueo/retirada de lotes, recuento y aprobación,
bloqueo de ubicaciones, configuración y registro local de invitaciones.

Los informes agregan movimientos por periodo y almacén. El panel calcula el valor
con disponible + reservado y coste unitario; identifica artículos sin valorar.
Los costes, líneas de expedición y existencias iniciales son datos de la emulación,
no datos reales de un ERP. Las fechas de los registros de referencia son de octubre
2026: la caducidad se calcula contra la fecha actual, sin mantener alertas ficticias.

## Alcance y decisiones pendientes

- Identidad (login, MFA, recuperación y proveedores externos), envío de correo,
  transportistas e impresoras industriales necesitan sus servicios reales.
  No se simula un envío externo exitoso. Las invitaciones se registran localmente.
- La impresión usa el navegador; no genera etiquetas SSCC homologadas.
- La reubicación opera sobre todo el disponible de la ubicación principal. El
  modelo actual no distribuye cantidades entre varias ubicaciones del mismo SKU.
- Los nuevos traspasos incluyen reserva, recogida y recepción. Los registros
  históricos de referencia sin líneas operativas se mantienen en consulta.
- Se conserva el selector Sistema/Claro/Oscuro hasta decidir su ubicación de diseño.
- La biblioteca compartida está en `../shared/ui`; ver `../shared/README.md`.
