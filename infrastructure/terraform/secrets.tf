# La contraseña de la base la genera y guarda RDS (manage_master_user_password). Aquí van la
# clave de Django y el token de Valkey. Las credenciales de R2 no: las crea quien despliega
# antes del primer apply y Terraform solo recibe su ARN (s3_credentials_secret_arn), así su
# valor no pasa por el código ni por el estado.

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
