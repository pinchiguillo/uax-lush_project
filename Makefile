SHELL := /bin/bash

# Puertos: .env de la raíz (plantilla en example.env). Se copia al leer el
# Makefile, no en una receta, porque hay que incluirlo ya.
ifeq ($(wildcard .env),)
$(shell [ -f example.env ] && cp example.env .env)
endif
-include .env
APP_PORT ?= 5190
BACKOFFICE_PORT ?= 5191
AUTH_PORT ?= 5192
BACKOFFICE_API_PORT ?= 8100
MINIO_PORT ?= 9100
MINIO_CONSOLE_PORT ?= 9101
COGNITO_LOCAL_PORT ?= 9102

# Servicios del host (npm run dev) en formato nombre:directorio:puerto.
HOST_SERVICES := app:app:$(APP_PORT) backoffice:backoffice:$(BACKOFFICE_PORT) auth:auth:$(AUTH_PORT)
# La API corre en Docker (infrastructure/compose.yml) detrás del gateway nginx,
# que es lo que escucha en este puerto.
API_SERVICE := backend:backend:$(BACKOFFICE_API_PORT)
SERVICES := $(HOST_SERVICES) $(API_SERVICE)
# app y auth se entregan como estáticos (dist/), sin imagen: solo los que tienen Dockerfile.
IMAGE_SERVICES := $(foreach s,$(SERVICES),$(if $(wildcard $(word 2,$(subst :, ,$(s)))/Dockerfile),$(s)))
HOST_DIRS := $(sort $(foreach s,$(HOST_SERVICES),$(word 2,$(subst :, ,$(s)))))
# infrastructure/ también tiene .env (compose), así que entra en install y update.
DIRS := $(sort $(foreach s,$(SERVICES),$(word 2,$(subst :, ,$(s)))) infrastructure)
# MinIO y cognito-local también ocupan puertos del host, aunque no sean servicios
# con tests.
SERVICE_PORTS := $(foreach s,$(SERVICES),$(word 3,$(subst :, ,$(s)))) $(MINIO_PORT) $(MINIO_CONSOLE_PORT) $(COGNITO_LOCAL_PORT)

# Dos servicios en el mismo puerto no pueden arrancar: se avisa al leer el Makefile.
ifneq ($(words $(sort $(SERVICE_PORTS))),$(words $(SERVICE_PORTS)))
$(error Puertos repetidos en la configuración: $(SERVICE_PORTS). Revisa .env)
endif

# Stack de Docker: gateway, API, Postgres, Redis, MinIO y cognito-local. Publican en
# 127.0.0.1 el gateway (la API), MinIO y cognito-local; Postgres y Redis solo los
# alcanza la API.
COMPOSE_FILE := infrastructure/compose.yml
COMPOSE := docker compose -f $(COMPOSE_FILE)
# ps, logs y down no usan las contraseñas, pero compose valida el fichero entero al
# interpolarlo. Con valores de relleno funcionan aunque infrastructure/.env ya no exista.
COMPOSE_NOSECRET = POSTGRES_PASSWORD=$${POSTGRES_PASSWORD:-unused} REDIS_PASSWORD=$${REDIS_PASSWORD:-unused} MINIO_ROOT_PASSWORD=$${MINIO_ROOT_PASSWORD:-unused} $(COMPOSE)
export API_PORT := $(BACKOFFICE_API_PORT)
export MINIO_PORT MINIO_CONSOLE_PORT COGNITO_LOCAL_PORT

# Publicación. RELEASE es el tag de las imágenes y sale del fichero VERSION, que va
# al repo: con := y después de incluir .env, ningún .env local lo tapa, y
# `make publish RELEASE=x.y.z` sigue mandando. ECR no admite reescribir tags, así que
# hay que subir VERSION en cada release. PUBLISH_REGISTRY vacío = no se sube nada.
# PLATFORM es amd64 porque es lo que construye este equipo; para Graviton (arm64)
# hace falta binfmt, y entonces hay que cambiar también cpu_architecture en Terraform.
RELEASE := $(strip $(shell cat VERSION))
PUBLISH_REGISTRY ?=
PLATFORM ?= linux/amd64

# Terraform. El estado va a un bucket S3 que tiene que existir antes del primer
# deploy: make deploy TF_STATE_BUCKET=nombre-del-bucket.
AWS_REGION ?= eu-west-1
TF_STATE_BUCKET ?=
TF_DIR := infrastructure/terraform
TF := terraform -chdir=$(TF_DIR)

.PHONY: install up down clear update urls health tests build build-backend check-backend scan-backend push-backend audit push publish deploy check-images tf-init check-state-bucket infra-env seed remote-tests

# Contraseñas de infrastructure/.env que se generan solas si faltan o están vacías.
# POSTGRES_PASSWORD no: Postgres solo la lee al crear el volumen, y cambiarla dejaría
# la API sin acceso a un pgdata existente. Redis no persiste y MinIO lee la suya en
# cada arranque, así que estas sí se pueden generar.
GENERATED_SECRETS := REDIS_PASSWORD MINIO_ROOT_PASSWORD
INFRA_ENV := infrastructure/.env

# Crea infrastructure/.env si falta y rellena las contraseñas generables. Nunca
# cambia un valor que ya exista.
infra-env:
	@f=$(INFRA_ENV); [ -f $$f ] || { cp infrastructure/example.env $$f && echo "Creado $$f desde example.env"; }; \
	for v in $(GENERATED_SECRETS); do grep -q "^$$v=." $$f && continue; \
		pw=$$(LC_ALL=C tr -dc 'A-Za-z0-9' < /dev/urandom | head -c 32); \
		if grep -q "^$$v=" $$f; then sed -i "s|^$$v=.*|$$v=$$pw|" $$f; \
		else [ -z "$$(tail -c 1 $$f)" ] || echo >> $$f; echo "$$v=$$pw" >> $$f; fi; \
		echo "Generada $$v en $$f"; \
	done

install: infra-env ## Crea los .env que falten y las dependencias (npm ci)
	@# Nunca pisa un .env existente. El de la raíz ya se crea al leer el Makefile; esta línea lo deja explícito.
	@[ -f .env ] || { [ -f example.env ] && cp example.env .env && echo "Creado .env desde example.env"; }; true
	@for d in $(DIRS); do [ -f $$d/.env ] || for ex in .env.example example.env env.example; do \
		[ -f $$d/$$ex ] && cp $$d/$$ex $$d/.env && echo "Creado $$d/.env desde $$ex" && break; done; done; true
	@for d in $(HOST_DIRS); do if [ -f $$d/package.json ]; then (cd $$d && npm ci) || exit 1; fi; done

# $(1) directorio, $(2) puerto, $(3) nombre. `set -m` deja cada Vite en su propio
# grupo, para que `make down` lo pare entero. Sin stdin, porque en segundo plano
# leer de la terminal lo detendría.
define start_svc
(cd $(1) && { set -m; npm run dev -- --port $(2) --strictPort < /dev/null > $(CURDIR)/.logs/$(3).log 2>&1 & echo $$! > $(CURDIR)/.logs/$(3).pid; });
endef

up: infra-env ## Levanta gateway, API, Postgres, Redis, MinIO y cognito-local (Docker) y las apps Vite en segundo plano (logs en .logs/)
	@# Antes de arrancar nada: los puertos de los servicios del host tienen que estar
	@# libres; los de Docker (API, MinIO, cognito-local) solo si su contenedor no está
	@# ya levantado. Si no, compose deja el stack a medias al fallar el bind.
	@api_up=; $(COMPOSE_NOSECRET) ps -q api 2>/dev/null | grep -q . && api_up=1; \
	busy=; for r in $(HOST_SERVICES) $(API_SERVICE); do IFS=: read n d p <<< "$$r"; \
		if [ "$$n" = backend ] && [ -n "$$api_up" ]; then continue; fi; \
		if [ -f .logs/$$n.pid ] && kill -0 $$(cat .logs/$$n.pid) 2>/dev/null; then continue; fi; \
		curl -s -m 1 -o /dev/null http://localhost:$$p/; c=$$?; \
		[ $$c -eq 7 ] || busy="$$busy $$n:$$p"; \
	done; \
	for r in minio:$(MINIO_PORT) minio:$(MINIO_CONSOLE_PORT) cognito-local:$(COGNITO_LOCAL_PORT); do IFS=: read n p <<< "$$r"; \
		$(COMPOSE_NOSECRET) ps -q $$n 2>/dev/null | grep -q . && continue; \
		curl -s -m 1 -o /dev/null http://localhost:$$p/; c=$$?; \
		[ $$c -eq 7 ] || busy="$$busy $$n:$$p"; \
	done; \
	if [ -n "$$busy" ]; then echo "Puerto ocupado por otro proceso:$$busy. Cámbialo en .env y vuelve a probar."; exit 1; fi
	@$(COMPOSE) up -d --build --wait || { echo "El stack de Docker no está sano. Últimas líneas de la API:"; $(COMPOSE_NOSECRET) logs --tail 30 api gateway; exit 1; }
	@for d in $(HOST_DIRS); do if [ -f $$d/package.json ] && [ ! -d $$d/node_modules ]; then (cd $$d && npm ci) || exit 1; fi; done
	@mkdir -p .logs
	@for r in $(HOST_SERVICES); do IFS=: read n d p <<< "$$r"; \
		if [ -f .logs/$$n.pid ] && kill -0 $$(cat .logs/$$n.pid) 2>/dev/null; then echo "$$n ya está levantado"; continue; fi; \
		$(call start_svc,$$d,$$p,$$n) \
	done
	@# Espera a que cada servicio responda. Si uno del host muere, o no responde, enseña el final de su log.
	@fail=; for r in $(SERVICES); do IFS=: read n d p <<< "$$r"; ok=; \
		for i in $$(seq 60); do \
			if [ -f .logs/$$n.pid ]; then kill -0 $$(cat .logs/$$n.pid) 2>/dev/null || break; fi; \
			curl -s -m 1 -o /dev/null http://localhost:$$p/ && ok=1 && break; \
			sleep 1; done; \
		[ -n "$$ok" ] && continue; \
		echo "$$n no responde en el puerto $$p."; [ -f .logs/$$n.log ] && tail -n 15 .logs/$$n.log | sed 's/^/    /'; fail=1; \
	done; [ -z "$$fail" ] || exit 1
	@$(MAKE) --no-print-directory urls

urls: ## Lista las URLs de los servicios
	@for r in $(SERVICES); do IFS=: read n d p <<< "$$r"; echo "$$n: http://localhost:$$p"; done
	@echo "minio (S3, como R2): http://localhost:$(MINIO_PORT)"
	@echo "minio (consola): http://localhost:$(MINIO_CONSOLE_PORT)"
	@echo "cognito-local: http://localhost:$(COGNITO_LOCAL_PORT) (pool local_lush, cuenta de prueba en infrastructure/cognito-local/README.md)"
	@echo "postgres, redis: sin puerto publicado (solo red interna de Docker, los alcanza la API)"

# Dos niveles: el healthcheck de Docker de cada servicio (Postgres y Redis no tienen
# otro, no publican puerto) y una petición real a cada URL publicada, que además
# prueba el camino desde el host (gateway, binds en 127.0.0.1, apps Vite).
health: ## Comprueba la salud del stack: healthchecks de Docker y URLs publicadas
	@fail=; \
	echo "== Docker"; \
	for s in gateway api postgres redis minio cognito-local; do \
		h=$$($(COMPOSE_NOSECRET) ps --format '{{.Health}}' $$s 2>/dev/null); \
		if [ "$$h" = healthy ]; then printf '  %-15s ok\n' $$s; \
		else printf '  %-15s %s\n' $$s "$${h:-parado}"; fail=1; fi; \
	done; \
	st=$$($(COMPOSE_NOSECRET) ps -a --format '{{.State}} {{.ExitCode}}' minio-init 2>/dev/null); \
	if [ "$$st" = "exited 0" ]; then printf '  %-15s ok (bucket creado)\n' minio-init; \
	else printf '  %-15s %s\n' minio-init "$${st:-no ejecutado}"; fail=1; fi; \
	echo "== URLs"; \
	for r in $(foreach s,$(HOST_SERVICES),$(word 1,$(subst :, ,$(s))):http://localhost:$(word 3,$(subst :, ,$(s)))/) \
		backend:http://localhost:$(BACKOFFICE_API_PORT)/health \
		minio:http://localhost:$(MINIO_PORT)/minio/health/live \
		minio-consola:http://localhost:$(MINIO_CONSOLE_PORT)/ \
		cognito-local:http://localhost:$(COGNITO_LOCAL_PORT)/health; do \
		n=$${r%%:*}; u=$${r#*:}; \
		c=$$(curl -s -m 3 -o /dev/null -w '%{http_code}' $$u); \
		if [ "$$c" = 200 ]; then printf '  %-15s ok   %s\n' $$n $$u; \
		else printf '  %-15s %s  %s\n' $$n "$$( [ "$$c" = 000 ] && echo 'sin respuesta' || echo "HTTP $$c")" $$u; fail=1; fi; \
	done; \
	[ -z "$$fail" ] || { echo "Hay servicios con problemas (make up para levantarlos; logs: docker compose -f $(COMPOSE_FILE) logs <servicio>)"; exit 1; }

down: ## Baja el stack de Docker y las apps Vite. Los datos de Postgres, MinIO y cognito-local se conservan
	@for f in .logs/*.pid; do [ -f $$f ] && kill -- -$$(cat $$f) 2>/dev/null; rm -f $$f; done; true
	@$(COMPOSE_NOSECRET) down || exit 1

# Vuelve a estado de fábrica: para todo, borra los volúmenes de Docker (datos de
# Postgres), los .env y .logs. Pide confirmación; CONFIRM=yes la salta. Después,
# make install && make up empieza de cero.
clear: ## Borra .env, volúmenes de Docker y .logs (pide confirmación; CONFIRM=yes la salta)
	@if [ "$(CONFIRM)" != "yes" ]; then printf "Esto borra los .env, los volúmenes de Docker (datos de Postgres) y .logs. ¿Seguro? [y/N] "; read ans; [ "$$ans" = "y" ] || { echo "Cancelado."; exit 1; }; fi
	@-$(MAKE) --no-print-directory down
	@$(COMPOSE_NOSECRET) down -v --remove-orphans || exit 1
	@for f in .env $(foreach d,$(DIRS),$(d)/.env); do [ -f $$f ] && rm -f $$f && echo "Borrado $$f"; done; true
	@rm -rf .logs && echo "Borrado .logs/"
	@echo "Listo. Para empezar de cero: make install && make up"

# Con git: pull --ff-only y npm ci solo si cambió package-lock.json. Sin git: npm
# update dentro de los rangos de package.json. La API se reconstruye con make build,
# así que aquí no hay nada que actualizar. Si el stack estaba levantado, lo para y
# lo vuelve a levantar.
update: ## Para el stack, actualiza repos o dependencias y lo vuelve a levantar si estaba levantado
	@was_up=; for f in .logs/*.pid; do [ -f $$f ] && kill -0 $$(cat $$f) 2>/dev/null && was_up=1; done; \
	$(COMPOSE_NOSECRET) ps -q api 2>/dev/null | grep -q . && was_up=1; \
	if [ -n "$$was_up" ]; then echo "== Parando el stack"; $(MAKE) --no-print-directory down || exit 1; fi; \
	failed=; for d in $(DIRS); do \
		if [ -d $$d/.git ]; then \
			echo "== $$d: git pull"; before=$$(git -C $$d rev-parse HEAD); \
			git -C $$d pull --ff-only || { failed="$$failed $$d"; continue; }; \
			if [ -f $$d/package.json ] && ! git -C $$d diff --quiet $$before HEAD -- package-lock.json; then \
				echo "== $$d: package-lock.json ha cambiado, npm ci"; (cd $$d && npm ci) || exit 1; fi; \
		elif [ -f $$d/package.json ]; then \
			echo "== $$d: no es un repo git, npm update"; (cd $$d && npm update) || exit 1; \
		fi; \
	done; \
	[ -z "$$failed" ] || echo "Aviso: no se han podido actualizar:$$failed (revísalos a mano)"; \
	if [ -n "$$was_up" ]; then $(MAKE) --no-print-directory up; \
	else echo "El stack estaba parado y sigue parado (make up para levantarlo)."; fi

# Cada proyecto con Dockerfile construye su etapa `test` y la ejecuta en un contenedor;
# los que no tienen imagen (app y auth) pasan lint, build y tests con el Node del host.
# Los smoke tests llaman al stack local (SMOKE_URL). El backend recibe además MinIO
# (MINIO_URL y las credenciales de infrastructure/.env) para sus tests de almacenamiento.
# Después se repite contra el Postgres del stack (red interna `data`): SQLite no tiene
# bloqueos de fila, así que los tests de concurrencia solo corren ahí.
# Al final, test_cognito_live corre dentro del contenedor api: es el único con las COGNITO_*
# del compose y acceso a cognito-local, que es justo la configuración que comprueba.
# Si no había nada levantado, se levanta antes y se apaga al terminar; si ya
# había algo, se deja como estaba.
tests: ## Tests en contenedores; levanta el stack si no está y lo apaga al acabar
	@any=; for r in $(SERVICES); do IFS=: read n d p <<< "$$r"; \
		curl -s -m 1 -o /dev/null http://localhost:$$p/ && any=1; done; \
	$(COMPOSE_NOSECRET) ps -q api 2>/dev/null | grep -q . && any=1; \
	$(MAKE) --no-print-directory up || { [ -n "$$any" ] || $(MAKE) --no-print-directory down; exit 1; }; \
	started=; [ -n "$$any" ] || started=1; \
	status=0; \
	for r in $(SERVICES); do IFS=: read n d p <<< "$$r"; \
		if [ ! -f $$d/Dockerfile ]; then \
			(cd $$d && npm run lint && npm run build && SMOKE_URL=http://localhost:$$p npm test) || { status=1; break; }; \
			continue; \
		fi; \
		docker build -q --target test -t lush-$$n-test $$d >/dev/null || { status=1; break; }; \
		extra=; [ -f $$d/manage.py ] && extra="--env-file infrastructure/.env -e MINIO_URL=http://localhost:$(MINIO_PORT)"; \
		docker run --rm --network host -e SMOKE_URL=http://localhost:$$p $$extra lush-$$n-test || { status=1; break; }; \
		if [ -f $$d/manage.py ]; then \
			docker run --rm --network infrastructure_data --env-file infrastructure/.env -e POSTGRES_HOST=postgres lush-$$n-test || { status=1; break; }; \
		fi; \
	done; \
	[ $$status -ne 0 ] || $(COMPOSE_NOSECRET) exec -T api python manage.py test accounts.test_cognito_live --noinput || status=1; \
	if [ -n "$$started" ]; then $(MAKE) --no-print-directory down; fi; \
	exit $$status

seed: ## Crea la organización de demostración en la API que está levantada: make seed EMAIL=tu@correo
	@[ -n "$(EMAIL)" ] || { echo "Falta EMAIL: make seed EMAIL=tu@correo"; exit 1; }
	@$(COMPOSE_NOSECRET) exec -T api python manage.py seed_demo --email "$(EMAIL)"

# Tests de conexión contra el servidor desplegado (backend/core/test_remote.py), desde local y en
# la imagen de test. Sin REMOTE_URL se omiten. El usuario del test con token llega del entorno del
# shell (REMOTE_COGNITO_ENDPOINT, REMOTE_COGNITO_CLIENT_ID, REMOTE_TEST_USERNAME y
# REMOTE_TEST_PASSWORD), nunca de un fichero del repo. --network host: el Cognito de Floci se
# alcanza por un túnel SSH a localhost:4566.
remote-tests: ## Tests de conexión contra el servidor: make remote-tests REMOTE_URL=https://...
	@docker build -q --target test -t lush-backend-test backend >/dev/null || exit 1
	@docker run --rm --network host -e REMOTE_URL="$(REMOTE_URL)" -e REMOTE_COGNITO_ENDPOINT -e REMOTE_COGNITO_CLIENT_ID \
		-e REMOTE_TEST_USERNAME -e REMOTE_TEST_PASSWORD lush-backend-test python manage.py test core.test_remote --noinput -v 2

check-state-bucket:
	@[ -n "$(TF_STATE_BUCKET)" ] || { echo "Falta TF_STATE_BUCKET (bucket S3 del estado de Terraform)"; exit 1; }

tf-init: check-state-bucket ## Inicializa Terraform con el estado remoto en S3
	@$(TF) init -input=false -backend-config="bucket=$(TF_STATE_BUCKET)" -backend-config="region=$(AWS_REGION)"

# Imágenes de producción, etiquetadas lush-<servicio>:RELEASE, y estáticos (dist/) de
# los proyectos sin imagen (app y auth). VITE_APP_URL y VITE_BACKOFFICE_URL son los únicos
# destinos de auth; VITE_AUTH_URL, adonde mandan app y backoffice sin sesión; VITE_API_URL,
# la API (obligatoria); VITE_COGNITO_*, el cliente público del pool. Una variable vacía en el
# entorno pisa el .env de Vite, así que las de la sesión se exigen antes de compilar.
VITE_BUILD_VARS = VITE_APP_URL=$(VITE_APP_URL) VITE_BACKOFFICE_URL=$(VITE_BACKOFFICE_URL) VITE_AUTH_URL=$(VITE_AUTH_URL) VITE_API_URL=$(VITE_API_URL) VITE_COGNITO_ENDPOINT=$(VITE_COGNITO_ENDPOINT) VITE_COGNITO_CLIENT_ID=$(VITE_COGNITO_CLIENT_ID)
build: ## Construye las imágenes de producción (etapa prod) y los estáticos de app y auth
	@$(foreach v,VITE_COGNITO_CLIENT_ID VITE_COGNITO_ENDPOINT VITE_AUTH_URL VITE_API_URL VITE_APP_URL VITE_BACKOFFICE_URL,$(if $($(v)),,echo "Falta $(v) en el .env de la raíz: sin ella el bundle no sabría autenticar."; exit 1;)) true
	@for r in $(filter-out $(IMAGE_SERVICES),$(SERVICES)); do IFS=: read n d p <<< "$$r"; \
		$(VITE_BUILD_VARS) npm --prefix $$d run build || exit 1; \
	done
	@for r in $(IMAGE_SERVICES); do IFS=: read n d p <<< "$$r"; \
		docker build --platform $(PLATFORM) --target prod --build-arg VITE_APP_URL=$(VITE_APP_URL) --build-arg VITE_AUTH_URL=$(VITE_AUTH_URL) --build-arg VITE_API_URL=$(VITE_API_URL) -t lush-$$n:$(RELEASE) $$d || exit 1; \
	done

build-backend: ## Construye solo la imagen de producción del backend
	@docker build --platform $(PLATFORM) --target prod -t lush-backend:$(RELEASE) backend

# Arranca la imagen con un Postgres de usar y tirar, sin tocar el stack. /health contesta antes de
# cargar las rutas, así que se pide también /version; y se crean los clientes de boto3, porque la
# imagen solo lleva los datos de los servicios que se usan.
check-backend: ## Comprueba que la imagen de producción del backend arranca y no lleva nada de más
	@n=lush-check-$$$$; img=lush-backend:$(RELEASE); mkdir -p .logs; log=.logs/check-backend.log; \
	extra=$$(docker run --rm $$img sh -c "find /app -name 'test*' -o -name '*testing*' -o -name '*.env' -o -name '.env*' -o -name bench; find /opt/venv/bin -name ruff -o -name 'pip*'") || exit 1; \
	[ -z "$$extra" ] || { echo "La imagen lleva ficheros de más:"; echo "$$extra"; exit 1; }; \
	trap 'docker stop -t 2 $$n-api $$n-pg >/dev/null 2>&1' EXIT; \
	docker run -d --rm --name $$n-pg -e POSTGRES_DB=backoffice -e POSTGRES_USER=backoffice -e POSTGRES_PASSWORD=check postgres:17-alpine >/dev/null || exit 1; \
	for i in $$(seq 30); do docker exec $$n-pg pg_isready -q -h 127.0.0.1 -U backoffice && break; sleep 1; done; \
	docker run --rm --name $$n-api --network container:$$n-pg -e DJANGO_SECRET_KEY=check -e POSTGRES_HOST=127.0.0.1 -e POSTGRES_PASSWORD=check -e COGNITO_JWKS_URL=http://localhost/jwks -e COGNITO_ISSUER=http://localhost/check_1 -e COGNITO_APP_CLIENT_ID=check $$img >$$log 2>&1 & \
	get="import urllib.request as u; [print(p, u.urlopen('http://127.0.0.1:8000'+p, timeout=2).status) for p in ('/health', '/version')]"; \
	ok=; for i in $$(seq 60); do docker exec $$n-api python -c "$$get" 2>/dev/null && ok=1 && break; sleep 1; done; \
	[ -n "$$ok" ] || { echo "La imagen no arranca:"; tail -n 30 $$log; exit 1; }; \
	docker exec $$n-api python manage.py check && \
	docker exec $$n-api python -c "import boto3; boto3.resource('s3', region_name='x'); [boto3.client(s, region_name='eu-west-1') for s in ('cognito-idp', 'sts')]" && \
	docker image inspect -f "$$img: {{.Size}} bytes" $$img

# Vulnerabilidades conocidas y secretos de la imagen, con Trivy en un contenedor. Falla con high o
# critical, como make audit. La base de datos de Trivy se guarda en un volumen para no bajarla cada vez.
TRIVY_IMAGE := aquasec/trivy:0.77.0
scan-backend: ## Analiza la imagen del backend con Trivy (falla con high o critical; informe en .logs/)
	@mkdir -p .logs; \
	docker run --rm -v /var/run/docker.sock:/var/run/docker.sock:ro -v lush-trivy-cache:/root/.cache $(TRIVY_IMAGE) \
		image --scanners vuln,secret --severity HIGH,CRITICAL --exit-code 1 --no-progress lush-backend:$(RELEASE) \
		| tee .logs/trivy-backend.txt; exit $${PIPESTATUS[0]}

# Solo sube una imagen que acaba de pasar el análisis. Un tag ya subido no se reescribe (en ECR
# además es inmutable): para publicar otra imagen hay que subir VERSION. BACKEND_REPO es el
# repositorio dentro del registry; en el ECR de Floci del servidor, `app` (ver README).
BACKEND_REPO ?= lush-backend
push-backend: scan-backend ## Analiza la imagen del backend y la sube a PUBLISH_REGISTRY sin reescribir un tag
	@[ -n "$(PUBLISH_REGISTRY)" ] || { echo "Falta PUBLISH_REGISTRY (por ejemplo, ghcr.io/pinchiguillo)."; exit 1; }; \
	dst=$(PUBLISH_REGISTRY)/$(BACKEND_REPO):$(RELEASE); \
	if docker manifest inspect $$dst >/dev/null 2>&1; then echo "$$dst ya existe y no se reescribe. Sube VERSION para publicar otra imagen."; exit 0; fi; \
	docker tag lush-backend:$(RELEASE) $$dst && docker push $$dst

# Auditoría de dependencias dentro de contenedores: npm audit en las apps Vite
# (solo dependencias de producción, falla con high o critical) y pip-audit en el
# backend. Necesita red para consultar las bases de vulnerabilidades.
# CVE-2026-137940 (Pillow) se ignora: no hay versión corregida y solo afecta a ImageMath,
# que el backend no usa. Quitar la excepción cuando Pillow publique el arreglo.
audit: ## Audita las dependencias (npm audit y pip-audit) en contenedores
	@for r in $(SERVICES); do IFS=: read n d p <<< "$$r"; \
		if [ -f $$d/package.json ] && [ ! -f $$d/Dockerfile ]; then \
			docker run --rm -v "$$PWD/$$d":/work:ro -w /work node:24-alpine npm audit --omit=dev --audit-level=high || exit 1; \
		elif [ -f $$d/package.json ]; then \
			docker build -q --target test -t lush-$$n-test $$d >/dev/null || exit 1; \
			docker run --rm --entrypoint npm lush-$$n-test audit --omit=dev --audit-level=high || exit 1; \
		fi; \
		if [ -f $$d/manage.py ]; then \
			docker run --rm -v "$$PWD/$$d/requirements.txt":/work/requirements.txt:ro python:3.14-slim \
				sh -c "pip install -q --disable-pip-version-check --root-user-action=ignore pip-audit==2.10.1 && pip-audit --ignore-vuln CVE-2026-137940 -r /work/requirements.txt" || exit 1; \
		fi; \
	done

# Sube las imágenes a PUBLISH_REGISTRY. Sin destino no hace nada: las imágenes
# se quedan en local. Antes de subir, siempre pasa la auditoría.
push: audit ## Sube las imágenes a PUBLISH_REGISTRY (si no está vacío)
	@if [ -z "$(PUBLISH_REGISTRY)" ]; then echo "PUBLISH_REGISTRY vacío: imágenes solo en local, no se sube nada."; exit 0; fi; \
	host=$(word 1,$(subst /, ,$(PUBLISH_REGISTRY))); \
	case "$$host" in \
		*.amazonaws.com) \
			aws ecr get-login-password --region $(AWS_REGION) | docker login --username AWS --password-stdin $$host >/dev/null || exit 1; \
			for r in $(IMAGE_SERVICES); do IFS=: read n d p <<< "$$r"; \
				aws ecr describe-repositories --region $(AWS_REGION) --repository-names lush-$$n >/dev/null 2>&1 || \
				aws ecr create-repository --region $(AWS_REGION) --repository-name lush-$$n \
					--image-tag-mutability IMMUTABLE --image-scanning-configuration scanOnPush=true \
					--encryption-configuration encryptionType=AES256 >/dev/null || exit 1; \
			done;; \
	esac; \
	for r in $(IMAGE_SERVICES); do IFS=: read n d p <<< "$$r"; \
		docker tag lush-$$n:$(RELEASE) $(PUBLISH_REGISTRY)/lush-$$n:$(RELEASE) && \
		docker push $(PUBLISH_REGISTRY)/lush-$$n:$(RELEASE) || exit 1; \
	done

publish: tests build push ## Tests, imágenes de producción, auditoría y subida si hay destino
	@echo "== Release $(RELEASE) construida: $(if $(PUBLISH_REGISTRY),subida a $(PUBLISH_REGISTRY),sin destino, solo en local)"

# Sin construir: exige que `make publish` ya haya dejado la imagen del backend en
# local. Sube (con auditoría) y aplica Terraform. Pide confirmación antes de tocar nada.
check-images:
	@[ -n "$(PUBLISH_REGISTRY)" ] || { echo "make deploy necesita PUBLISH_REGISTRY: ECS saca la imagen de ahí."; exit 1; }
	@docker image inspect lush-backend:$(RELEASE) >/dev/null 2>&1 || { echo "No hay imagen local lush-backend:$(RELEASE). Ejecuta make publish antes."; exit 1; }
	@# Antes del push (tag inmutable): sin ellas, terraform apply las pediría por pantalla.
	@for v in TF_VAR_cognito_issuer TF_VAR_cognito_app_client_id TF_VAR_cognito_jwks_url \
		TF_VAR_s3_endpoint_url TF_VAR_s3_bucket TF_VAR_s3_public_url TF_VAR_s3_credentials_secret_arn \
		TF_VAR_cors_allowed_origins TF_VAR_app_public_url TF_VAR_allowed_hosts; do \
		[ -n "$$(printenv $$v)" ] || { echo "make deploy necesita $$v (ver Despliegue en el README)."; exit 1; }; done

deploy: check-images push tf-init ## Sube la imagen ya construida y aplica Terraform en producción (pide confirmación)
	@$(TF) apply -var region=$(AWS_REGION) -var image_tag=$(RELEASE) -var image_registry=$(PUBLISH_REGISTRY)
