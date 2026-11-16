SHELL := /bin/bash

# Puertos: .env de la raíz (plantilla en example.env). Se copia al leer el
# Makefile, no en una receta, porque hay que incluirlo ya.
ifeq ($(wildcard .env),)
$(shell [ -f example.env ] && cp example.env .env)
endif
-include .env
APP_PORT ?= 5190
BACKOFFICE_PORT ?= 5191
BACKOFFICE_API_PORT ?= 8100

# Servicios del host (npm run dev) en formato nombre:directorio:puerto.
HOST_SERVICES := app:app:$(APP_PORT) backoffice:backoffice:$(BACKOFFICE_PORT)
# La API corre en Docker (infrastructure/docker-compose.yml), junto a Postgres.
API_SERVICE := backend:backend:$(BACKOFFICE_API_PORT)
SERVICES := $(HOST_SERVICES) $(API_SERVICE)
# App se entrega como estáticos en app/dist, sin imagen Docker.
IMAGE_SERVICES := $(filter-out app:app:$(APP_PORT),$(SERVICES))
HOST_DIRS := $(sort $(foreach s,$(HOST_SERVICES),$(word 2,$(subst :, ,$(s)))))
# infrastructure/ también tiene .env (compose), así que entra en install y update.
DIRS := $(sort $(foreach s,$(SERVICES),$(word 2,$(subst :, ,$(s)))) infrastructure)
SERVICE_PORTS := $(foreach s,$(SERVICES),$(word 3,$(subst :, ,$(s))))

# Dos servicios en el mismo puerto no pueden arrancar: se avisa al leer el Makefile.
ifneq ($(words $(sort $(SERVICE_PORTS))),$(words $(SERVICE_PORTS)))
$(error Puertos repetidos en la configuración: $(SERVICE_PORTS). Revisa .env)
endif

# Stack de Docker: API y Postgres. Postgres no publica puertos; solo lo alcanza la
# API por la red interna. La API se publica en BACKOFFICE_API_PORT.
COMPOSE_FILE := infrastructure/docker-compose.yml
COMPOSE := docker compose -f $(COMPOSE_FILE)
# ps, logs y down no usan la contraseña, pero compose valida el fichero entero al
# interpolarlo. Con un valor de relleno funcionan aunque infrastructure/.env ya no exista.
COMPOSE_NOSECRET = POSTGRES_PASSWORD=$${POSTGRES_PASSWORD:-unused} $(COMPOSE)
export API_PORT := $(BACKOFFICE_API_PORT)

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

.PHONY: install up down clear update urls tests build audit push publish deploy check-images tf-init check-state-bucket

install: ## Crea los .env que falten y las dependencias (npm ci)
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

up: ## Levanta API y Postgres (Docker) y las apps Vite en segundo plano (logs en .logs/)
	@# Antes de arrancar nada: los puertos de los servicios del host tienen que estar
	@# libres; el de la API solo si el stack de Docker no está ya levantado.
	@api_up=; $(COMPOSE_NOSECRET) ps -q api 2>/dev/null | grep -q . && api_up=1; \
	busy=; for r in $(HOST_SERVICES) $(API_SERVICE); do IFS=: read n d p <<< "$$r"; \
		if [ "$$n" = backend ] && [ -n "$$api_up" ]; then continue; fi; \
		if [ -f .logs/$$n.pid ] && kill -0 $$(cat .logs/$$n.pid) 2>/dev/null; then continue; fi; \
		curl -s -m 1 -o /dev/null http://localhost:$$p/; c=$$?; \
		[ $$c -eq 7 ] || busy="$$busy $$n:$$p"; \
	done; \
	if [ -n "$$busy" ]; then echo "Puerto ocupado por otro proceso:$$busy. Cámbialo en .env y vuelve a probar."; exit 1; fi
	@$(COMPOSE) up -d --build --wait || { echo "El stack de Docker no está sano. Últimas líneas de la API:"; $(COMPOSE_NOSECRET) logs --tail 30 api; exit 1; }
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
	@echo "postgres: sin puerto publicado (solo red interna de Docker)"

down: ## Baja la API, Postgres (Docker) y las apps Vite. Los datos de Postgres se conservan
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

# App ejecuta sus checks con Node en el host; los demás proyectos usan su etapa test.
# Los smoke tests llaman al stack local (SMOKE_URL).
# Si no había nada levantado, se levanta antes y se apaga al terminar; si ya
# había algo, se deja como estaba.
tests: ## Checks de App y tests en contenedores; levanta y apaga el stack si hace falta
	@any=; for r in $(SERVICES); do IFS=: read n d p <<< "$$r"; \
		curl -s -m 1 -o /dev/null http://localhost:$$p/ && any=1; done; \
	$(COMPOSE_NOSECRET) ps -q api 2>/dev/null | grep -q . && any=1; \
	$(MAKE) --no-print-directory up || { [ -n "$$any" ] || $(MAKE) --no-print-directory down; exit 1; }; \
	started=; [ -n "$$any" ] || started=1; \
	status=0; \
	for r in $(SERVICES); do IFS=: read n d p <<< "$$r"; \
		if [ "$$n" = app ]; then \
			(cd $$d && npm run lint && npm run build && SMOKE_URL=http://localhost:$$p npm test) || { status=1; break; }; \
			continue; \
		fi; \
		docker build -q --target test -t lush-$$n-test $$d >/dev/null || { status=1; break; }; \
		docker run --rm --network host -e SMOKE_URL=http://localhost:$$p lush-$$n-test || { status=1; break; }; \
	done; \
	if [ -n "$$started" ]; then $(MAKE) --no-print-directory down; fi; \
	exit $$status

check-state-bucket:
	@[ -n "$(TF_STATE_BUCKET)" ] || { echo "Falta TF_STATE_BUCKET (bucket S3 del estado de Terraform)"; exit 1; }

tf-init: check-state-bucket ## Inicializa Terraform con el estado remoto en S3
	@$(TF) init -input=false -backend-config="bucket=$(TF_STATE_BUCKET)" -backend-config="region=$(AWS_REGION)"

# Estáticos de App e imágenes de los demás servicios.
build: ## Compila app/dist y construye las imágenes de producción
	@npm --prefix app run build
	@for r in $(IMAGE_SERVICES); do IFS=: read n d p <<< "$$r"; \
		docker build --platform $(PLATFORM) --target prod -t lush-$$n:$(RELEASE) $$d || exit 1; \
	done

# Auditoría de dependencias dentro de contenedores: npm audit en las apps Vite
# (solo dependencias de producción, falla con high o critical) y pip-audit en el
# backend. Necesita red para consultar las bases de vulnerabilidades.
audit: ## Audita las dependencias (npm audit y pip-audit) en contenedores
	@for r in $(SERVICES); do IFS=: read n d p <<< "$$r"; \
		if [ "$$n" = app ]; then \
			docker run --rm -v "$$PWD/$$d":/work:ro -w /work node:24-alpine npm audit --omit=dev --audit-level=high || exit 1; \
			continue; \
		fi; \
		if [ -f $$d/package.json ]; then \
			docker build -q --target test -t lush-$$n-test $$d >/dev/null || exit 1; \
			docker run --rm --entrypoint npm lush-$$n-test audit --omit=dev --audit-level=high || exit 1; \
		fi; \
		if [ -f $$d/manage.py ]; then \
			docker run --rm -v "$$PWD/$$d/requirements.txt":/work/requirements.txt:ro python:3.14-slim \
				sh -c "pip install -q --disable-pip-version-check --root-user-action=ignore pip-audit==2.10.1 && pip-audit -r /work/requirements.txt" || exit 1; \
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

deploy: check-images push tf-init ## Sube la imagen ya construida y aplica Terraform en producción (pide confirmación)
	@$(TF) apply -var region=$(AWS_REGION) -var image_tag=$(RELEASE) -var image_registry=$(PUBLISH_REGISTRY)
