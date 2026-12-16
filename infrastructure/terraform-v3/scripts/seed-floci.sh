#!/usr/bin/env bash
# Siembra el entorno de Floci de la VM (es de desarrollo): crea un usuario en el Cognito de Floci y
# la organización de demostración (seed_demo) con ese correo como administrador.
# Uso, en la VM:  sudo ./seed-floci.sh tu@correo
# La contraseña se pide al ejecutarlo (12 caracteres, mayúscula, minúscula y número: la política
# del pool) y no se guarda en ningún sitio. Es idempotente: repetirlo solo cambia la contraseña.
set -euo pipefail
EMAIL=${1:?Uso: seed-floci.sh tu@correo}
POOL_NAME=${POOL_NAME:-almacenes}
export AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test AWS_DEFAULT_REGION=us-east-1
aws() { command aws --endpoint-url http://localhost:4566 "$@"; }

pool=$(aws cognito-idp list-user-pools --max-results 20 --query "UserPools[?Name=='$POOL_NAME'].Id | [0]" --output text)
[ -n "$pool" ] && [ "$pool" != None ] || { echo "No hay pool $POOL_NAME en Floci"; exit 1; }
app=$(docker ps --format '{{.Names}}' | grep -E '^floci-aws-ecs-.*-app$' | head -1)
[ -n "$app" ] || { echo "No hay ninguna tarea del backend en marcha"; exit 1; }

read -rsp "Contraseña para $EMAIL: " password; echo
aws cognito-idp admin-create-user --user-pool-id "$pool" --username "$EMAIL" --message-action SUPPRESS \
  --user-attributes Name=email,Value="$EMAIL" Name=email_verified,Value=true >/dev/null 2>&1 ||
  echo "El usuario ya existía en Cognito: solo se cambia la contraseña."
aws cognito-idp admin-set-user-password --user-pool-id "$pool" --username "$EMAIL" --password "$password" --permanent
unset password

docker exec "$app" python manage.py seed_demo --email "$EMAIL"
