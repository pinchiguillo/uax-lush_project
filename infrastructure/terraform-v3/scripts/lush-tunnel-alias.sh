#!/usr/bin/env bash
# Floci (a diferencia de Fargate) no comparte la red entre los contenedores de una tarea de ECS:
# cloudflared no llega al backend por localhost. Este servicio conecta cada contenedor `app` a la
# red lush-tunnel con el alias lush-backend, y cada `cloudflared` a esa misma red, en cuanto Floci
# los arranca. La ruta del túnel apunta a http://lush-backend:8000.
# Es una red añadida: no toca la conexión del backend con Postgres y Valkey.
# Se instala con scripts/lush-tunnel-alias.service (ver el README).
set -u
NET=lush-tunnel

docker network inspect "$NET" >/dev/null 2>&1 || docker network create "$NET" >/dev/null

conectar() {
  local args
  case "$1" in
    floci-aws-ecs-*-app) args=(--alias lush-backend) ;;
    floci-aws-ecs-*-cloudflared) args=() ;;
    *) return 0 ;;
  esac
  # Si ya está conectado (reinicio del servicio), Docker lo dice y no pasa nada.
  if out=$(docker network connect "${args[@]}" "$NET" "$1" 2>&1); then
    echo "conectado $1 a $NET ${args[*]}"
  elif [[ "$out" != *"already exists"* ]]; then
    echo "no se pudo conectar $1: $out" >&2
  fi
}

# Los que ya están en marcha (reinicio de la VM o del servicio) y después cada arranque nuevo.
for c in $(docker ps --format '{{.Names}}'); do conectar "$c"; done
docker events --filter type=container --filter event=start --format '{{.Actor.Attributes.name}}' |
  while read -r c; do conectar "$c"; done
