# Aquí están la contraseña de Postgres y la clave de Django.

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
