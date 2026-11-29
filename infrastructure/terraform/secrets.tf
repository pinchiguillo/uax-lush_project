# La contraseña de Postgres y la clave de Django las genera y guarda Terraform aquí; el token de
# Valkey también (va dentro de REDIS_URL). Antes la contraseña de la base la gestionaba RDS
# (manage_master_user_password) y rotaba cada 7 días, pero las tareas solo leen el secreto al
# arrancar, así que a la semana la API dejaba de conectar. Las credenciales de R2 no van aquí: las
# crea quien despliega antes del primer apply y Terraform solo recibe su ARN
# (s3_credentials_secret_arn), así su valor no pasa por el código ni por el estado.

locals {
  # Versión de la contraseña de Postgres, fuente única para la BD (database.tf) y el secreto: con
  # write-only el valor efímero solo se vuelca cuando cambia. Para rotar, sube este número y vuelve
  # a aplicar; así las dos no pueden divergir (si solo subiera una, BD y secreto dejarían de cuadrar).
  postgres_password_version = 1
}

# Contraseña del usuario maestro de Postgres. La genera Terraform y la guarda en Secrets Manager
# sin rotación, como DJANGO_SECRET_KEY: antes la gestionaba RDS y rotaba cada 7 días, pero las
# tareas solo leen el secreto al arrancar, así que a la semana la API dejaba de conectar.
# Write-only (contraseña y secreto): el valor no pasa al estado. El random_password es efímero
# (genera uno nuevo en cada plan), pero solo se vuelca cuando sube postgres_password_version.
# Sin símbolos: RDS no admite @, " ni / en la contraseña maestra.
ephemeral "random_password" "postgres_password" {
  length  = 64
  special = false
}

resource "aws_secretsmanager_secret" "postgres_password" {
  name                    = "${local.name}/postgres-password"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "postgres_password" {
  secret_id                = aws_secretsmanager_secret.postgres_password.id
  secret_string_wo         = ephemeral.random_password.postgres_password.result
  secret_string_wo_version = local.postgres_password_version
}

resource "random_password" "django_secret_key" {
  length  = 64
  special = false
}

resource "aws_secretsmanager_secret" "django_secret_key" {
  name                    = "${local.name}/django-secret-key"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "django_secret_key" {
  secret_id     = aws_secretsmanager_secret.django_secret_key.id
  secret_string = random_password.django_secret_key.result
}

# Solo los metadatos del secreto de R2, nunca su valor (no pasa al estado): si el ARN no existe o
# el secreto usa una clave KMS propia (el rol de ejecución no tiene kms:Decrypt), falla el plan y
# no las tareas al final del apply. Quien lanza el plan necesita secretsmanager:DescribeSecret.
data "aws_secretsmanager_secret" "r2_credentials" {
  arn = var.s3_credentials_secret_arn

  lifecycle {
    postcondition {
      # Con la clave por defecto kms_key_id llega vacío o null. No vale coalesce(x, ""): falla si
      # todos sus argumentos están vacíos. Ni contains() con null: no lo admite.
      condition     = contains(["", "alias/aws/secretsmanager"], self.kms_key_id == null ? "" : self.kms_key_id)
      error_message = "El secreto de R2 tiene que usar la clave por defecto de Secrets Manager (aws/secretsmanager)."
    }
  }
}

# Token de AUTH de Valkey. Solo letras y números: ElastiCache no admite algunos símbolos
# (@, ", /) y así no hay nada que escapar en la URL.
resource "random_password" "redis_auth_token" {
  length  = 64
  special = false
}

# REDIS_URL entera como secreto, porque lleva el token. rediss:// (TLS) y el token
# url-encoded, que es lo que espera la caché de Django.
resource "aws_secretsmanager_secret" "redis_url" {
  name                    = "${local.name}/redis-url"
  recovery_window_in_days = 7
}

resource "aws_secretsmanager_secret_version" "redis_url" {
  secret_id     = aws_secretsmanager_secret.redis_url.id
  secret_string = "rediss://:${urlencode(random_password.redis_auth_token.result)}@${aws_elasticache_replication_group.redis.primary_endpoint_address}:${aws_elasticache_replication_group.redis.port}/0"
}
