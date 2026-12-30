# lush_project

Monorepo con dos frontends Vite (React + TypeScript), una API Django + DRF e
infraestructura (compose de desarrollo y Terraform). El detalle está en
[README.md](README.md); aquí solo lo que el agente necesita tener a mano.

## Estructura

- `app/`, `backoffice/` y `auth/`: frontends Vite. `app/` y `auth/` no tienen imagen: se entregan como estáticos.
- `backend/`: API Django + DRF (la usan app, auth y backoffice).
- `infrastructure/`: `compose.yml` de desarrollo y `terraform/` de producción.
- `Makefile`: punto de entrada de todos los flujos. Usa siempre `make`, no comandos sueltos.
- `VERSION`: versión de las imágenes (`RELEASE`).

## Comandos del Makefile

| Comando | Para qué sirve |
| --- | --- |
| `make install` | Crea los `.env` que falten (sin pisar los existentes) e instala dependencias con `npm ci`. |
| `make up` | Levanta gateway, API, Postgres, Redis, MinIO y cognito-local en Docker y las apps Vite en segundo plano (logs en `.logs/`). |
| `make down` | Baja todo. Los datos de Postgres y MinIO se conservan. |
| `make urls` | Lista las URLs de los servicios. |
| `make health` | Healthchecks de Docker de cada servicio y petición a cada URL publicada; falla si algo no está sano. |
| `make update` | Para el stack, actualiza repos o dependencias y lo vuelve a levantar si estaba levantado. |
| `make tests` | Tests en contenedores. Levanta el stack si no está y lo apaga al acabar. |
| `make build` | Construye las imágenes de producción (etapa `prod`) como `lush-<servicio>:RELEASE`. |
| `make build-backend` | Construye solo la imagen de producción del backend. |
| `make check-backend` | Comprueba que esa imagen arranca y no lleva tests ni `.env`. |
| `make scan-backend` | Analiza esa imagen con Trivy; falla con high o critical (informe en `.logs/`). |
| `make push-backend` | Pasa por `scan-backend` y sube la imagen a `PUBLISH_REGISTRY` sin reescribir un tag ya subido. |
| `make audit` | En contenedores: `npm audit` (falla con high o critical) y `pip-audit` (falla con cualquier vulnerabilidad, salvo las excepciones anotadas en el `Makefile`). |
| `make push` | Pasa por `audit` y sube las imágenes a `PUBLISH_REGISTRY` (no sube nada si está vacío). |
| `make publish` | `tests`, `build` y `push`. |
| `make deploy` | No construye: sube la imagen ya construida por `make publish` y ejecuta `terraform apply` (exige `PUBLISH_REGISTRY`, `TF_STATE_BUCKET`, las `TF_VAR_*` de Cognito, R2 y los front, `TF_VAR_allowed_hosts` y, en `prod`, `TF_VAR_certificate_arn`; lista en el README). |
| `make clear` | Borra `.env`, volúmenes de Docker y `.logs`. Destructivo; pide confirmación. |

## Puertos

- `5190`: app (Vite, en el host).
- `5191`: backoffice (Vite, en el host).
- `5192`: auth (Vite, en el host).
- `8100`: API (Docker, a través del gateway nginx).
- `9100` y `9101`: MinIO, API S3 y consola (Docker). Hace de Cloudflare R2.
- `9102`: cognito-local, emulador de Cognito (Docker).
- Postgres y Redis no publican ningún puerto: solo los alcanza la API por la red interna `data`.
  El gateway es la única entrada a la API y no está en esa red.

Los puertos se pueden cambiar en el `.env` de la raíz (plantilla en `example.env`).

## Tests

Los tests corren en contenedores con `make tests`, pero antes levantan el stack con
`make up`, que arranca las apps Vite en el host: hace falta Node en el host (no Python).
No instales nada fuera de `make install`.

## Reglas duras

- No leas ni commitees ningún `.env`, `.env.*`, `*.env` ni `.envrc` (ni `*.tfstate`, `*.tfvars`, `*.tfvars.json`
  ni planes de Terraform como `tfplan`). Las plantillas son `example.env`; las copias reales con otro nombre
  (`local.env`, `prod.env`...) también son secretos.
- No ejecutes sin confirmación explícita de la persona: `make publish`, `make push`,
  `make deploy`, `terraform apply`, `docker push` ni `git push`.
- Sube la versión en `VERSION` antes de publicar; es la única fuente de `RELEASE`:
  ECR tiene tags inmutables y no admite reescribir uno ya subido.
- Nunca pongas secretos en imágenes, código ni Terraform.

## Flujo de trabajo

- `develop` es la rama de integración; `main` solo recibe releases desde `develop`.
- Cada trabajo nace de un issue:
  `gh issue develop <n> --base develop --name feature/<n>-<slug> --checkout` (o `hotfix/<n>-<slug>`).
- El PR va a `develop` y enlaza el issue (`Issue: #<n>`). `Closes #<n>` solo cierra en la rama
  por defecto (`main`): va en el PR de release de `develop` a `main`, uno por issue incluido.
- Tablero "Kanban uax-lush_project", columna Status de cada issue:
  - `TODO`: pendiente, sin rama.
  - `In Development`: se ha empezado a trabajar en él (rama creada).
  - `In Revision`: PR abierto, a la espera de revisión.
  - `Next Release`: PR fusionado en `develop`, pendiente de salir en un release.
  - `Done`: publicado en un release.

## Entorno agéntico

- `.claude/skills/kanban/`: skill para crear la rama de un issue y moverlo en el tablero.
- `.claude/skills/release/`: skill para preparar y publicar releases.
- `.claude/agents/infra-reviewer.md`: subagente que revisa Terraform antes de cualquier `apply`.
- `.claude/hooks/terraform-fmt.sh`: hook que formatea con `terraform fmt` los `.tf` editados.
- `.claude/settings.json`: permisos del proyecto (allow, ask y deny) y el hook. Los deny de secretos son una
  defensa parcial, no un aislamiento:
  - Frenan Read/Edit y las lecturas por Bash con la ruta escrita, pero no los comodines del shell
    (`cat .*` o `cat infrastructure/terraform/*` leen `.env` y `*.tfvars.json` sin preguntar).
  - No cubren el código del repo que lanzan los objetivos permitidos (`make tests/build/up`, `npm run`,
    `manage.py test`); el `Makefile` además carga `.env`. Por eso no uses `acceptEdits` ni `auto` aquí:
    el aviso al editar es la barrera real.
  - El `grep` de Claude Code respeta `.gitignore`: todo fichero con secretos debe estar ignorado.
  - La garantía real sería el sandbox de Bash con `denyRead` (necesita `bubblewrap` y `socat`).
- `.github/`: plantillas de issue y de PR, `CODEOWNERS` y el workflow de CI (`make tests` y `make audit`; en `main`, además, la imagen del backend).

## Convenciones

- Los mensajes a las personas (respuestas, commits, PRs, issues, documentación) van en español, con ortografía correcta.
- Comentarios de código y de Makefile o Dockerfile: breves, en español, y explican el porqué.
