# Datos legales de las organizaciones — #46

Especificación funcional y de validación para implementar General en
`/settings/people?tab=general`. Origen: [issue #46](https://github.com/pinchiguillo/uax-lush_project/issues/46)
y [review del PR #45](https://github.com/pinchiguillo/uax-lush_project/pull/45).
Fuentes consultadas el **11 de noviembre de 2026**.

Este documento define el resultado de la subtarea; no declara implementados sus
requisitos. Las reglas identificadas como **decisión de producto** concretan el
comportamiento de Estiba y no son obligaciones impuestas literalmente por una ley.

## 1. Ámbito y decisiones

- Estiba factura su servicio a la organización cliente. El emisor es la entidad
  jurídica que explota Estiba; la organización es el destinatario. No intercambiar
  sus datos ni usar la marca «Estiba» como sustituto de la identidad del emisor.
- Primera implementación: organizaciones con NIF español de entidad y domicilio
  fiscal en España, incluidas entidades sin personalidad jurídica. No exigir que
  todas estén inscritas en el Registro Mercantil.
- Los autónomos, identificadores extranjeros y domicilios extranjeros quedan
  fuera del alta automática inicial: indicar «Este tipo de identificación requiere
  revisión» y permitir solicitarla al backoffice. No calificarlos de ilegales.
  No emitir hasta que exista un perfil fiscal y un tratamiento tributario soportado.
- Razón social, NIF y domicilio fiscal completos son obligatorios antes de activar
  la facturación. Se permite un borrador incompleto durante el alta.
- **Decisión de producto:** identidad fiscal gestionada por backoffice; domicilio,
  contacto y preferencias editables por Administración de la organización.
- Las reglas y metadatos deben llegar a la pantalla mediante consumers, siguiendo
  la review. La API será la autoridad para validación, autorización y persistencia.

## 2. Diccionario de datos y validación

La identidad y el domicilio alimentan la factura completa del cliente
([RD 1619/2012, art. 6](https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696#a6)).
Los tamaños, estructura y restricciones de entrada siguientes son decisiones de
producto. Validar después de quitar espacios exteriores; admitir acentos,
apóstrofos, guiones y signos de denominaciones reales, sin interpretar HTML.
Rechazar caracteres de control, no truncar silenciosamente y devolver errores por campo.

| Campo propuesto | Obligatorio | Validación y uso |
|---|---|---|
| `organizationId` | Sistema | Identificador interno inmutable; el NIF no es la clave de acceso ni de relaciones. |
| `name` | Producto | Nombre visible, 1–120 caracteres. No sustituye a la razón social en facturas. |
| `legalName` | Fiscal | Denominación completa, 1–200 caracteres. No imponer mínimo de cuatro caracteres, sufijo «S.L.» ni una regex de nombres. Cotejar con documentación fiscal al verificar la identidad. |
| `taxId` | Fiscal | NIF de entidad: normalización, formato, clase de control y cálculo de §3. Guardar como texto. |
| `fiscalAddress.line1` | Fiscal | Vía y número o indicación «s/n», 1–200 caracteres; admitir domicilios de polígonos, parajes y otros formatos. |
| `fiscalAddress.line2` | No | Complemento, hasta 200 caracteres. |
| `fiscalAddress.postalCode` | Producto, para ES | Texto de cinco dígitos ASCII; prefijo provincial 01–52. No perder ceros iniciales. Esto no acredita que exista el domicilio. |
| `fiscalAddress.city` | Fiscal | Municipio, 1–100 caracteres. |
| `fiscalAddress.provinceCode` | Producto, para ES | Código 01–52, consistente con los dos primeros dígitos del CP; etiqueta de catálogo que incluya Ceuta y Melilla. |
| `fiscalAddress.countryCode` | Fiscal/producto | País explícito; `ES` en el flujo inicial. Cambiar país requiere revisión fiscal. |
| `billingEmail` | Producto | Correo de entrega de facturas, máximo 254 caracteres y formato de email; preferir buzón funcional. Confirmar un cambio antes de enviar documentación al nuevo destino. No prueba identidad fiscal. |
| `billingContactName` | No | Nombre del contacto, hasta 120 caracteres; no pedir DNI ni domicilio personal. |
| `privacyContactEmail` | Producto | Canal para derechos de las personas; email válido. No equivale a nombrar un DPD. |
| `privacyNoticeVersion`, `privacyNoticeUrl` | Antes de invitar personas | Versión publicada y enlace HTTPS accesible sin iniciar sesión al aviso aplicable; conservar versiones anteriores y fecha de publicación. |
| `taxVerification` | Sistema/backoffice | Estado, fecha, método, revisor y referencia de evidencia: `pending`, `verified`, `rejected`. No asignar `verified` por pasar una regex. |
| `fiscalProfileVersion`, `effectiveAt` | Sistema | Versión y entrada en vigor para determinar qué datos toma una nueva factura. |

El domicilio fiscal es independiente de la dirección de almacenes o entrega. No
inferirlo del almacén seleccionado. Un NIF español o un CP válido tampoco decide
por sí solo el IVA: Canarias, Ceuta, Melilla y operaciones transfronterizas requieren
clasificación fiscal por el sistema de facturación/backoffice.

No recoger en General copias de DNI de trabajadores, fecha de nacimiento, datos
de salud ni tarjetas bancarias. Los justificantes fiscales, cuando sean necesarios,
se reciben por un canal restringido, con acceso y plazo propios.

## 3. NIF: formato, control y verificación

### 3.1 Contrato del validador

Etiqueta de interfaz: **NIF de la entidad**. «CIF» es la denominación histórica.
La [Orden EHA/451/2008, arts. 2–5](https://www.boe.es/buscar/act.php?id=BOE-A-2008-3580)
define nueve caracteres: clave de entidad, siete dígitos y control. Claves:
`A B C D E F G H J N P Q R S U V W`. No incluir K/L/M mediante el rango `J-N`:
corresponden a personas físicas. No inferir provincia de los siete dígitos.

**Decisión técnica de normalización:** aceptar letras ASCII minúsculas, espacios
ASCII y guiones de presentación; eliminarlos y pasar a mayúsculas. Rechazar otros
caracteres, incluidos caracteres Unicode parecidos a letras/dígitos ASCII. No
rellenar dígitos ausentes ni convertir O en 0. El prefijo intracomunitario `ES`
no forma parte de este campo: pedir el NIF sin ese prefijo.

Formato normalizado: `^[ABCDEFGHJNPQRSUVW][0-9]{7}[0-9A-J]$`.
La regex es solo el primer paso. Para la aceptación automática se adopta la
clasificación de control de la [nota técnica del DIT de la AEAT, pp. 4–7
(copia alojada por CAIB)](https://www.caib.es/sites/civitasmanualsisuport/f/41519):

| Clave inicial | Control esperado |
|---|---|
| A, B, C, D, E, F, G, H, J, U, V | Número |
| N, P, Q, R, S, W | Letra A–J |

Es una referencia técnica histórica, no una norma nueva. Si un documento fiscal
oficial discrepa del validador, resolverlo en backoffice mediante cotejo censal y
registrar la excepción y su evidencia; no modificar el NIF para que pase el algoritmo.

### 3.2 Cálculo que debe implementar el producto

Para los siete dígitos `d1…d7`, excluyendo la letra inicial y el control:

```text
pares = d2 + d4 + d6
impares = suma de los dígitos decimales de (2*d1), (2*d3), (2*d5), (2*d7)
c = (10 - ((pares + impares) mod 10)) mod 10
control numérico = representación decimal de c
control alfabético = "JABCDEFGHI"[c]   // índice desde cero
```

Esta es la regla aritmética adoptada para la comprobación técnica del producto;
no atribuir su fórmula al RD de facturación ni afirmar que la Orden publica el
algoritmo. Comparar el último carácter con la representación exigida por su clave.
El caso `c = 0` produce `0` o `J`, nunca `10`.

Pasar el cálculo no acredita existencia, titularidad, vigencia ni alta en VIES.
La [comprobación censal de la AEAT](https://sede.agenciatributaria.gob.es/Sede/ayuda/consultas-informaticas/presentacion-declaraciones-ayuda-tecnica/modelo-030/comprobacion-nif-terceros-efectos-censales.html)
es una operación distinta y puede devolver identificación, baja o revocación.
**Decisión de producto:** backoffice coteja NIF/denominación antes de activar
facturación; baja, revocación o falta de identificación requieren resolución.
No guardar credenciales de AEAT en la app ni simular que existe una integración.

### 3.3 Casos de aceptación del futuro validador

Los ejemplos comprueban aritmética; no son clientes verificados ni datos para producción.

| Entrada | Resultado |
|---|---|
| ` b-12345674 ` | Normalizar a `B12345674`; control correcto. |
| `B12345675` | Rechazar: control incorrecto. |
| `B1234567D` | Rechazar: B exige control numérico. |
| `P1234567D` | Control alfabético correcto. |
| `P12345674` | Rechazar: P exige letra. |
| `G12345674` / `G1234567D` | Aceptar el primero; segundo requiere revisión, no aceptación automática. |
| `B00000000` / `P0000000J` | Casos matemáticos de control cero; no equivalen a identidad censal. |
| `B86412530` | Rechazar: el ejemplo actual del prototipo tiene control incorrecto; para esa secuencia el control es 3. |
| `K1234567L`, `12345678Z`, `X1234567L` | Tipo no soportado en alta de entidades; derivar a revisión. |
| `I1234567D`, `B1234567`, `B123456745`, `B12.345674` | Rechazar formato. |
| `ESB12345674`, `Ｂ12345674`, cadena vacía | Pedir NIF sin prefijo, rechazar caracteres no admitidos o indicar obligatorio, respectivamente. |

Para una ampliación a autónomos se necesitará un tipo de titular explícito y otro
validador. DNI y NIE usan módulo 23; en NIE se sustituye X/Y/Z por 0/1/2, según
[Interior](https://www.interior.gob.es/opencms/es/servicios-al-ciudadano/tramites-y-gestiones/dni/calculo-del-digito-de-control-del-nif-nie/).
No aplicarles el algoritmo de entidades; K/L/M y formatos históricos requieren
cobertura específica antes de habilitarlos.

## 4. Facturas de Estiba

Para factura completa: número correlativo y serie cuando proceda; fecha de
expedición; identidad completa, NIF y domicilio del emisor y destinatario en el
supuesto B2B nacional; descripción, precio unitario sin impuesto y descuentos;
base imponible, tipos y cuotas separados; fecha de operación/anticipo si difiere.
Desglosar bases con tratamientos distintos. Añadir menciones de exención,
inversión del sujeto pasivo, facturación por destinatario o regímenes especiales
cuando correspondan. Las rectificativas requieren serie propia y referencia a
lo rectificado. Si aplica el art. 6.5, incluir QR o su contenido electrónico;
la mención VERI*FACTU solo cuando se remiten los registros en ese sistema.
([RD 1619/2012, arts. 6 y 15](https://www.boe.es/buscar/act.php?id=BOE-A-2012-14696#a6)).

Contrato de implementación de Estiba:

| Origen | Datos que aporta |
|---|---|
| Perfil del emisor, gestionado en backoffice | Identidad fiscal real de Estiba, domicilio, configuración tributaria y datos registrales aplicables. |
| Perfil fiscal versionado del cliente | `legalName`, `taxId`, domicilio y país; establecimiento relevante cuando proceda. |
| Motor de facturación | Numeración, fechas, periodo del servicio, líneas, bases, impuestos, menciones, total y moneda. |
| Configuración comercial | Email de entrega, vencimiento y medio de pago; no sustituyen ningún dato fiscal. |

**Decisiones de producto:** emitir factura completa para este servicio; calcular
importes con decimales monetarios, no floats sin política de redondeo; mostrar
total y moneda; bloquear emisión si faltan datos, revisión o tratamiento fiscal.
No fijar un 21 % universal. No permitir al cliente editar impuestos o números de factura.

Al emitir, guardar una copia inmutable de los datos fiscales y líneas utilizados,
con la versión del perfil. Cambiar General afecta a emisiones futuras. Una
corrección de una factura anterior pasa por el flujo de rectificación de backoffice,
sin regenerar el documento histórico con los nuevos datos.

El desarrollo del motor, sus obligaciones de factura electrónica B2B y sistemas
informáticos de facturación, formatos y calendarios se debe resolver en su tarea
de implementación. Completar General no acredita ese cumplimiento.

## 5. Personas de las organizaciones: privacidad

### 5.1 Responsables, finalidades y bases

Como criterio para el diseño contractual, la organización decide el uso de datos
de su personal; Estiba los procesa por su cuenta, con contrato de encargo y
subencargados regulados. Para su propia contratación, cobro y seguridad, Estiba
actúa como responsable. Cada tratamiento necesita una base concreta; el contrato
con una empresa no convierte a sus empleados en partes de ese contrato.
([RGPD, arts. 6 y 28](https://www.boe.es/buscar/doc.php?id=DOUE-L-2016-80807)).

| Tratamiento | Criterio y decisión de producto |
|---|---|
| Acceso de empleados y operaciones de almacén | La organización documentará necesidad contractual laboral, si procede (6.1.b), u otra base pertinente; para interés legítimo (6.1.f), documentará necesidad, proporcionalidad y ponderación. Estiba ejecuta sus instrucciones. |
| Contactos profesionales del cliente | Interés legítimo limitado a la relación profesional; la presunción del art. 19 LOPDGDD no autoriza cualquier uso ni el seguimiento indiscriminado del personal. |
| Facturación con datos personales | Obligaciones fiscales/contables (6.1.c); contrato (6.1.b) cuando la propia persona es parte. |
| Seguridad y prevención de abuso por Estiba | Interés legítimo documentado, con datos y accesos mínimos; separar estos registros del rendimiento laboral. |
| Marketing opcional | Fuera de los datos necesarios para usar Estiba. Si se introduce, finalidad y base separadas, con análisis adicional de comunicaciones comerciales. |

La presunción para contactos profesionales y el bloqueo proceden de
[LOPDGDD, arts. 19 y 32](https://www.boe.es/buscar/act.php?id=BOE-A-2018-16673).
No exigir «consiento el tratamiento» para habilitar una cuenta laboral. Registrar
que se informó no equivale a obtener consentimiento ni a justificar el tratamiento.

### 5.2 Datos mínimos y aviso

**Decisión de producto:** conservar `personId` y una pertenencia independiente por
organización (`membershipId`), nombre visible, email de acceso, rol general,
permisos por almacén y estado. Cargo es opcional. Último acceso y eventos de
seguridad llevan finalidad, permisos y plazo propios. Nunca identificar una
persona por su nombre ni borrar sus otras pertenencias al salir de una organización.

El aviso debe identificar responsable y contacto/DPD si procede, finalidades,
bases e intereses legítimos, destinatarios, transferencias y garantías, plazos,
derechos y reclamación ante AEPD; explicar obligatoriedad y consecuencias, y
decisiones automatizadas si existen. Para datos obtenidos indirectamente, incluir
categorías y origen, informando como máximo en un mes y antes si hay primera
comunicación o cesión. ([RGPD, arts. 13–14](https://www.boe.es/buscar/doc.php?id=DOUE-L-2016-80807)).

Implementar una primera capa en invitación/alta y enlace persistente al detalle,
siguiendo la [orientación de AEPD sobre información clara y accesible](https://www.aepd.es/preguntas-frecuentes/2-tus-obligaciones-como-responsable-del-tratamiento/6-el-deber-de-informacion/FAQ-0247-como-debo-cumplir-con-el-deber-de-informar).
No esperar al primer login para informar a una persona invitada. Mostrar por
separado el aviso de su organización y el de tratamientos propios de Estiba.

Contrato de publicación: versión inmutable, idioma, texto/enlace, responsable,
finalidades, bases y fecha. Registrar `noticeVersion`, `membershipId`, fecha y
canal de entrega, sin afirmar que abrir una pantalla constituye consentimiento.
Administración propone contacto y aviso de la organización; backoffice publica
la versión tras comprobar que los apartados están completos. Los avisos propios
de Estiba solo los gestiona Estiba. No publicar plantillas con nombres o contactos
ficticios: completar la entidad emisora, proveedores, transferencias y canales
reales antes del alta de personas en producción.

### 5.3 Conservación, baja y supresión

La limitación de conservación y las excepciones a supresión permiten conservar
lo necesario por obligación legal o reclamaciones, no todo el perfil indefinidamente.
([RGPD, arts. 5 y 17](https://www.boe.es/buscar/doc.php?id=DOUE-L-2016-80807)).
El bloqueo exige reservar los datos, impidiendo incluso su visualización ordinaria,
para atender responsabilidades durante sus plazos; después se destruyen.
([LOPDGDD, art. 32](https://www.boe.es/buscar/act.php?id=BOE-A-2018-16673#a32)).

Política operativa inicial de Estiba; los plazos de 30/90 días son decisiones de
producto, no plazos generales del RGPD:

| Categoría | Plazo/evento y acción |
|---|---|
| Invitación pendiente | Caducar a los 7 días; eliminar email/token pendiente dentro de los 30 días siguientes a caducidad o revocación, salvo necesidad documentada. |
| Pertenencia y perfil operativo | Mientras exista acceso necesario. Al dar de baja, revocar permisos/sesiones de esa organización inmediatamente; retirar de directorios activos y depurar datos prescindibles dentro de 30 días. |
| Logs de autenticación/seguridad | 90 días desde el evento, después borrar o anonimizar; si hay incidente, retención separada y justificada con fecha de revisión. |
| Autoría de movimientos | Usar ID estable. Tras la baja, mostrar «Persona dada de baja»; conservar vínculo identificativo solo si hay finalidad y plazo documentados. Un ID reversible sigue siendo dato personal. |
| Facturas y justificantes contables | Calendario legal separado, sin retener por ello todo el perfil de usuario. |
| Evidencia de avisos, cambios fiscales y solicitudes de derechos | Guardar mínimo necesario; asignar finalidad, plazo de responsabilidad aplicable y fecha de revisión/borrado en cada categoría, no «para siempre». |
| Copias de seguridad | Rotación máxima de 90 días, acceso restringido, fuera del uso ordinario; reaplicar supresiones antes de reactivar una restauración. |

Para contabilidad, seis años desde el último asiento conforme al art. 30 del
Código de Comercio; la prescripción tributaria general de cuatro años no reduce
ese deber. Hay interrupciones y supuestos de conservación/comprobación superiores.
([AEAT: conservación de libros](https://sede.agenciatributaria.gob.es/Sede/impuesto-sobre-sociedades/gestion-impuesto-sobre-sociedades/obligaciones-contables-registrales/conservacion-libros.html)).
El motor de retención debe guardar `retentionReason`, `retentionUntil`, `legalHold`
y responsable de revisión. Una retención excepcional afecta solo a los registros
necesarios y se revisa; no prolonga el resto de datos.

Flujo de derechos: registrar solicitud, comprobar identidad de forma proporcional,
determinar responsable y organizaciones afectadas, responder y ejecutar supresión,
anonimización irreversible o bloqueo según categoría, incluyendo proveedores.
El plazo ordinario de respuesta es un mes; una ampliación justificada puede ser
de dos meses adicionales, informando dentro del primero.
([RGPD, art. 12](https://www.boe.es/buscar/doc.php?id=DOUE-L-2016-80807)).
Un administrador puede tramitar la baja de pertenencia, pero no denegar por sí
solo un derecho ni eliminar globalmente una identidad compartida.

Al terminar el contrato, ofrecer devolución/exportación y ejecutar devolución o
supresión conforme al encargo; separar los documentos que Estiba deba conservar
como responsable. Establecer como objetivo operativo 30 días para datos activos
y la rotación de copias anterior. Registrar ejecución y excepciones sin copiar
el contenido eliminado en logs de auditoría.

## 6. Matriz de edición y acceso

Esta matriz es una **decisión de producto** basada en mínimo privilegio; la ley
no prescribe qué pestaña debe editar cada dato. Administración significa el rol
de la organización, no cualquier persona con rol Responsable de almacén.

| Datos/acción | App: Administración | Otros roles de la app | Backoffice |
|---|---|---|---|
| Nombre comercial y preferencias operativas | Editar | Sin edición; solo datos necesarios para operar | Editar con permiso de gestión |
| Razón social y NIF | Consultar y solicitar cambio; alta como propuesta | Sin acceso fiscal por defecto | Verificar y aplicar con permiso fiscal |
| Domicilio fiscal español | Editar, validar y versionar | Sin acceso fiscal por defecto | Corregir con permiso fiscal y motivo |
| País, tipo de titular y situación tributaria | Solicitar cambio | Sin acceso | Resolver con permiso fiscal |
| Email/contacto de facturación | Editar con confirmación del destino | Sin acceso | Editar con permiso de facturación |
| Verificación y evidencias fiscales | Consultar estado; aportar por canal restringido | Sin acceso | Revisor autorizado; soporte ordinario no ve documentos |
| Datos fiscales del emisor, impuestos y facturas emitidas | Consultar facturas propias; solicitar rectificación | Sin acceso por defecto | Gestión de facturación; originales inmutables |
| Contacto y aviso de privacidad de la organización | Proponer cambios, consultar versión publicada | Consultar su aviso | Publicar versión con permiso de privacidad |
| Aviso de Estiba, retenciones y bloqueos legales | Consultar información aplicable; solicitar derechos | Consultar aviso y ejercer derechos propios | Privacidad gestiona; soporte no desbloquea datos |
| Personas y permisos | Gestionar pertenencias propias con política de roles | Perfil propio según permisos | Acceso excepcional autorizado y auditado |

Cambiar de NIF puede significar cambiar de contratante: comprobar representación,
contrato y continuidad; crear otra organización cuando corresponda. No reasignar
facturas, movimientos ni usuarios históricos a otra entidad mediante un simple PATCH.
Cambiar denominación manteniendo NIF también necesita evidencia y fecha de efecto.

Toda mutación comprueba sesión, organización y permiso en servidor, con lista
explícita de campos editables. Rechazar intentos de cambiar NIF/razón social desde
el endpoint ordinario aunque se manipule la petición. No confiar en `readOnly`,
controles ocultos ni un `organizationId` enviado por el cliente sin autorización.
Las sesiones de soporte de solo lectura no pueden mutar.

Auditar actor, organización, acción, campos cambiados, fecha, motivo, versión y
canal. Los valores anteriores/nuevos del perfil fiscal se conservan en su historial
restringido, no en logs generales. Usar control de versión para evitar sobrescrituras
concurrentes; aplicar cambios y auditoría de forma atómica.

## 7. Traducción a General y brechas detectadas al definir #46

Pantalla propuesta: datos fiscales (identidad de solo lectura y solicitud de
cambio), domicilio estructurado, contacto de facturación, privacidad (contacto,
aviso publicado y solicitud de derechos) y preferencias operativas separadas.
Mostrar estado pendiente/verificado y errores junto al campo, conservando el borrador
si falla el guardado. El nombre comercial es obligatorio por producto, no por ley.

| Punto de partida | Cambio requerido |
|---|---|
| `app/src/consumers/fixtures/settings.ts`: `legalRequirementsSpec` | Sustituir regex permisiva, incorporar checksum, metadatos de obligatoriedad/edición y referencia a esta especificación. No describir a toda entidad como sociedad mercantil. |
| `validateLegalFiscalData` | Eliminar mínimos arbitrarios de 4/8 caracteres y la búsqueda de cualquier CP dentro de una dirección libre; validar campos estructurados y devolver errores distinguibles. |
| `app/src/consumers/warehouse.ts`: `saveGeneralSettings` | Separar edición ordinaria de solicitudes fiscales; respetar rol, versión y organización; normalizar antes de validar. |
| `app/src/pages/Permissions.tsx`: General | Sustituir el `required` universal y la edición libre de identidad por metadatos del consumer; admitir normalización de minúsculas antes de la validación HTML. Quitar números de issue del texto visible al cliente. |
| Fixtures de NIF `B86412530` | Sustituir por datos de prueba con control correcto, sin atribuir verificación censal. |
| Backend `core/models.py` | No hay modelo de dominio implementado: faltan perfil fiscal, versiones, autorización, avisos, retención y auditoría persistentes. Los mocks no garantizan cumplimiento. |
| Perfil de organización del backoffice | Consumir la misma fuente fiscal y estados que la app; evitar duplicar identidad fiscal en campos independientes. |

## 8. Criterios de aceptación para construir a partir de #46

1. Diccionario, matriz de permisos y algoritmo tienen una única implementación
   de referencia por capa, con casos equivalentes en frontend y backend.
2. Todos los casos de §3.3 están cubiertos; checksum, formato y verificación censal
   producen estados distintos. No se factura un borrador incompleto.
3. Se valida CP/provincia, municipio y vía por separado; nombres cortos legítimos,
   acentos y domicilios «s/n» no se rechazan por reglas mercantiles inventadas.
4. Administración cambia domicilio y contacto, pero un PATCH directo de NIF se
   rechaza. También se prueban otro tenant, rol sin permiso y soporte de solo lectura.
5. Una nueva dirección aparece en la siguiente factura y la anterior conserva su
   perfil original. Una corrección histórica utiliza el flujo de rectificación.
6. La invitación entrega el aviso vigente y queda registrada su versión; no hay
   consentimiento obligatorio para operaciones necesarias ni avisos ficticios.
7. Dar de baja revoca acceso a esa organización, conserva otras pertenencias y
   programa depuración por categoría; el bloqueo impide visualización ordinaria.
8. El proceso de retención y restauración demuestra borrado, retenciones justificadas
   y reaplicación de supresiones. Facturas y perfiles personales tienen calendarios separados.
9. Los textos/roles/campos llegan por consumers; UI y documentación distinguen
   obligaciones legales, decisiones de producto y funciones aún no implementadas.

Antes de producción deben completarse los datos reales del emisor, avisos, contrato
de encargo, proveedores y calendario de responsabilidades por tratamiento. Son
entradas de despliegue que no pueden deducirse de los fixtures del repositorio.

## 9. Implementación en esta rama

General incorpora campos estructurados, metadatos del consumer, errores por campo,
identidad de solo lectura, solicitudes fiscales/de privacidad, estado de verificación,
control de NIF y domicilio, versionado e historial de cambios. El consumer comprueba
organización, permiso explícito y versión; rechaza campos de identidad o internos en
el guardado ordinario. Los cambios de email quedan pendientes y no reemplazan el
destino vigente. Un borrador con errores se conserva; un conflicto requiere recarga.

La migración conserva la dirección libre anterior como referencia y pide completar
el desglose, sin adivinarlo. Mantiene el NIF antiguo sin corregirlo silenciosamente.
Los datos nuevos de demostración usan un control correcto y estado pendiente, nunca
verificación censal inventada.

**Límite de esta implementación:** utiliza el consumer mock y almacenamiento local
del proyecto. La sesión, historial y solicitudes locales no son una barrera de
seguridad de producción, una auditoría inmutable ni una entrega a un backoffice.
No almacenar datos personales reales en esta demostración. El backoffice de esta
rama sigue siendo la plantilla inicial y la API solo tiene salud/versión.

Quedan para la integración real: autorización y persistencia en servidor, revisión
y aprobación en backoffice, confirmación de email, aviso publicado, encargo y
ejecución de derechos/retención, bloqueo, facturas inmutables y motor de emisión.
El formulario no da estas funciones por implementadas. Las pruebas cubren las
reglas y transacciones del consumer y el flujo de General en navegador.
