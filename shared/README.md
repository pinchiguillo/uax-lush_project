# Repositorios compartidos

`ui/` contiene la biblioteca `@estiba/ui`, compartida por App y Backoffice.
Su código no depende de las aplicaciones: recibe el contexto de organización y
almacenes mediante propiedades. Ambos Vite y TypeScript resuelven el mismo origen.

La carpeta sustituye a `packages/` en la raíz. App la consume al compilar con Vite.
No se ha creado un repositorio remoto ni un submódulo: para separarlo físicamente
hace falta acordar su URL y publicar su historial. El manifiesto de `ui/` define
sus exports y dependencias para poder consumirlo como biblioteca independiente.
