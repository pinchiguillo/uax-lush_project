---
name: release
description: Publica una versión de lush_project. Úsala cuando el usuario quiera sacar una release, publicar una versión o desplegar a producción (tests, subir VERSION, make publish, auditoría, PR de develop a main y make deploy).
---

# Publicar una versión

Una release siempre sigue estos pasos, en este orden. Si una condición de parada se cumple, para, explica qué falla y no sigas.

Los comandos salen del `Makefile`; `RELEASE` sale de `VERSION`; `example.env` solo aporta los puertos y `PUBLISH_REGISTRY`. `make publish` y `make deploy` tocan Docker y AWS: no ejecutes nada de esto sin que el usuario haya pedido la release.

## Antes de empezar

- No leas ni edites ningún `.env`. Todo lo que la release necesita se pasa por línea de comandos.
- `RELEASE` sale del fichero `VERSION` (va al repo). El Makefile lo lee después del `.env`, así que ningún `.env` local lo tapa.
- Pregunta al usuario el registro de destino (`PUBLISH_REGISTRY`, por ejemplo `123456789012.dkr.ecr.eu-west-1.amazonaws.com`) y pásalo siempre en el comando. Si no da uno, para: sin registro, `make publish` solo deja imágenes locales y `make deploy` se niega.
- Para desplegar hacen falta además el bucket del estado de Terraform (`TF_STATE_BUCKET`) y estas variables, que el Makefile no pasa y van como variables de entorno (la tabla de "Despliegue" del README explica cada una):
  - Pool de Cognito: `TF_VAR_cognito_issuer`, `TF_VAR_cognito_app_client_id` y `TF_VAR_cognito_jwks_url`.
  - Bucket de R2: `TF_VAR_s3_endpoint_url`, `TF_VAR_s3_bucket`, `TF_VAR_s3_public_url` y `TF_VAR_s3_credentials_secret_arn` (el secreto con el token de R2 tiene que existir antes; el README dice cómo crearlo).
  - Front: `TF_VAR_cors_allowed_origins` (orígenes separados por comas) y `TF_VAR_app_public_url`.
  - Dominio público de la API: `TF_VAR_allowed_hosts` (dominios separados por comas, sin esquema, puerto ni ruta).
  - El ARN del certificado ACM, `TF_VAR_certificate_arn`: en `prod`, Terraform lo exige para servir la API por HTTPS.
- Hace falta Docker en marcha y, para subir a ECR, credenciales de AWS válidas (`AWS_REGION` por defecto `eu-west-1`).

## Pasos

1. **Rama limpia y actualizada.** Debes estar en `develop`, sin cambios sin commitear y al día con el remoto:
   `git switch develop && git pull --ff-only && git status --short`
   La salida de `git status --short` tiene que estar vacía.

2. **Tests.** `make tests`. Construye y ejecuta los tests de los tres proyectos en contenedores (levanta el stack si no estaba y lo apaga al acabar). `make publish` los vuelve a lanzar, pero así se falla pronto, antes de tocar la versión.

3. **Subir `VERSION`.** `develop` está protegido (el ruleset `protect-develop` exige PR), así que la subida de versión también sale de un issue. Crea o localiza el issue de la release, muévelo a `In Development` con la skill kanban (`.claude/skills/kanban/`) y crea su rama:
   `gh issue develop <n> --base develop --name feature/<n>-subir-version --checkout`
   Cambia la versión en `VERSION` (por ejemplo de `0.1.0` a `0.1.1`), haz commit, abre el PR a `develop` enlazando el issue (`Issue: #<n>`) y mueve el issue a `In Revision`. Al fusionarlo, muévelo a `Next Release`, vuelve a `develop` y actualízalo (`git switch develop && git pull --ff-only`). ECR se crea con tags inmutables (`IMMUTABLE`): un tag ya subido no se puede reescribir, así que reutilizar la versión hace fallar el `docker push`.

4. **Publicar.** Con el registro que te dio el usuario:
   `make publish PUBLISH_REGISTRY=<registro>`
   Encadena `tests`, `build` (imágenes `lush-<servicio>:RELEASE` para app, backoffice y backend, etapa `prod`), `audit` y `push`. La auditoría se ejecuta siempre antes de subir.

5. **Revisar la auditoría.** Lee la salida de `npm audit --omit=dev --audit-level=high` (app y backoffice) y de `pip-audit` (backend). Si hay fallos, `make` se detiene antes de subir nada: no intentes saltártelo. Confirma al final que aparece `== Release X.Y.Z construida: subida a <registro>`, con la versión de `VERSION`. Si dice `sin destino, solo en local`, para: no se ha subido nada.

6. **PR de `develop` a `main`.** Abre el PR con `gh pr create --base main --head develop`, con el cuerpo en español y una línea `Closes #<n>` por cada issue incluido en la release (también el de la subida de versión). `main` es la rama por defecto: solo ahí cierran esas palabras, así que los issues se cerrarán al fusionar.

7. **Desplegar, solo con confirmación explícita.** Antes, lanza el subagente `infra-reviewer` sobre `infrastructure/terraform/`: si su veredicto es `No aplicar todavía`, para y enseña los hallazgos. Después pregunta al usuario y espera un sí claro. Confirma antes que tienes el bucket del estado, todas las `TF_VAR_*` de arriba y el ARN del certificado: `make deploy` comprueba las `TF_VAR_*` antes del `push`, pero el bucket solo después, y Terraform solo exige el certificado al planificar. Si falta algo, para sin lanzar el comando. Si todo está listo:
   `TF_VAR_cognito_issuer=<issuer> TF_VAR_cognito_app_client_id=<cliente> TF_VAR_cognito_jwks_url=<jwks> TF_VAR_s3_endpoint_url=<endpoint-r2> TF_VAR_s3_bucket=<bucket-r2> TF_VAR_s3_public_url=<url-pública> TF_VAR_s3_credentials_secret_arn=<arn-secreto-r2> TF_VAR_cors_allowed_origins=<orígenes> TF_VAR_app_public_url=<url-app> TF_VAR_allowed_hosts=<dominio-api> TF_VAR_certificate_arn=<arn> make deploy PUBLISH_REGISTRY=<registro> TF_STATE_BUCKET=<bucket>`
   Sube las imágenes (con auditoría), inicializa Terraform y ejecuta `terraform apply`, que pide su propia confirmación; no la contestes por el usuario.

## Condiciones de parada

- El usuario no da un registro de destino (`PUBLISH_REGISTRY`).
- Auditoría con fallos (`npm audit` o `pip-audit`).
- Tests en rojo.
- Cambios sin commitear, o no estás en `develop` actualizado.
- `TF_STATE_BUCKET` o el ARN del certificado sin definir al ir a desplegar.
- Veredicto `No aplicar todavía` del subagente `infra-reviewer`.

## Cosas a tener presentes

- `make deploy` **no construye**: exige que `make publish` haya dejado `lush-backend:RELEASE` en el Docker local, con la misma versión. Si no está, falla con "No hay imagen local lush-backend:RELEASE". No cambies `VERSION`, de máquina ni borres imágenes entre `publish` y `deploy`.
- Las imágenes se construyen para `PLATFORM` (`linux/amd64` por defecto). No lo cambies sin ajustar también `cpu_architecture` en Terraform.

## Después

Cuando la release llegue a `main`, mueve a `Done` en el tablero los issues incluidos, también el de la subida de versión. Sigue la skill kanban (`.claude/skills/kanban/`).
