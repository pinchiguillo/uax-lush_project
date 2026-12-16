# Toda la infraestructura del diagrama en un solo módulo.
# Los entornos (envs/floci y envs/aws) solo cambian el provider y los valores: el código es el mismo.

resource "terraform_data" "check_tunnel" {
  lifecycle {
    precondition {
      condition     = !var.enable_tunnel || var.cloudflare_tunnel_token != "sin-tunel"
      error_message = "enable_tunnel = true necesita un cloudflare_tunnel_token real (export TF_VAR_cloudflare_tunnel_token=...)."
    }
  }
}

# ---------------------------------------------------------------- Red
module "network" {
  source               = "../network"
  name                 = var.name
  cidr                 = var.cidr
  az                   = var.az
  data_azs             = var.data_azs
  enable_nacls         = var.enable_nacls
  enable_vpc_endpoints = var.enable_vpc_endpoints
}

module "security" {
  source   = "../security"
  name     = var.name
  vpc_id   = module.network.vpc_id
  vpc_cidr = module.network.vpc_cidr
}

# ---------------------------------------------------------------- Secretos y claves
module "secrets" {
  source                   = "../secrets"
  name                     = var.name
  cloudflare_tunnel_token  = var.cloudflare_tunnel_token
  recovery_window_in_days  = var.protect_data ? 7 : 0
  kms_deletion_window_days = var.protect_data ? 30 : 7
}

# ---------------------------------------------------------------- Imágenes
module "ecr" {
  source       = "../ecr"
  name         = var.name
  kms_key_arn  = module.secrets.kms_key_arn
  force_delete = !var.protect_data
}

# ---------------------------------------------------------------- Login
module "cognito" {
  source        = "../cognito"
  name          = var.name
  callback_urls = ["https://${var.app_hostname}/auth/callback"]
  logout_urls   = ["https://${var.app_hostname}/"]

  allow_self_signup = var.cognito_allow_self_signup
}

# ---------------------------------------------------------------- Datos
module "database" {
  source              = "../database"
  name                = var.name
  subnet_ids          = module.network.data_subnet_ids
  sg_id               = module.security.rds_sg_id
  kms_key_id          = module.secrets.kms_key_arn
  instance_class      = var.db_instance_class
  multi_az            = var.db_multi_az
  deletion_protection = var.protect_data
  skip_final_snapshot = !var.protect_data
}

module "cache" {
  source                  = "../cache"
  name                    = var.name
  subnet_ids              = module.network.data_subnet_ids
  sg_id                   = module.security.cache_sg_id
  kms_key_arn             = module.secrets.kms_key_arn
  node_type               = var.cache_node_type
  recovery_window_in_days = var.protect_data ? 7 : 0
}

# ---------------------------------------------------------------- Cómputo
# ---------------------------------------------------------------- Secretos del backend
# Lo que la app (backend Django) recibe además de los de RDS. REDIS_URL lleva el token
# dentro, así que va entero como secreto: ECS no sabe componer una variable con un secreto.
resource "random_password" "django_secret_key" {
  length  = 50
  special = false
}

resource "aws_secretsmanager_secret" "django_secret_key" {
  name                    = "${var.name}/django-secret-key"
  kms_key_id              = module.secrets.kms_key_arn
  recovery_window_in_days = var.protect_data ? 7 : 0
}

resource "aws_secretsmanager_secret_version" "django_secret_key" {
  secret_id     = aws_secretsmanager_secret.django_secret_key.id
  secret_string = random_password.django_secret_key.result
}

resource "aws_secretsmanager_secret" "redis_url" {
  name                    = "${var.name}/redis-url"
  kms_key_id              = module.secrets.kms_key_arn
  recovery_window_in_days = var.protect_data ? 7 : 0
}

resource "aws_secretsmanager_secret_version" "redis_url" {
  secret_id     = aws_secretsmanager_secret.redis_url.id
  secret_string = "${var.cache_tls ? "rediss" : "redis"}://${var.cache_auth ? ":${module.cache.auth_token}@" : ""}${coalesce(var.cache_host, module.cache.host)}:${module.cache.port}/0"
}

locals {
  # En AWS salen de los módulos; en Floci cambian (ver envs/floci/terraform.tfvars.example).
  cognito_issuer = coalesce(var.cognito_issuer, module.cognito.issuer)
}

module "ecs_cluster" {
  source = "../ecs_cluster"
  name   = var.name
  secret_arns = [
    module.database.master_secret_arn,
    module.secrets.tunnel_token_arn,
    module.cache.auth_secret_arn,
    aws_secretsmanager_secret.django_secret_key.arn,
    aws_secretsmanager_secret.redis_url.arn,
  ]
  kms_key_arn = module.secrets.kms_key_arn
}

module "app" {
  source             = "../app_service"
  name               = "${var.name}-app"
  cluster_arn        = module.ecs_cluster.cluster_arn
  execution_role_arn = module.ecs_cluster.execution_role_arn
  task_role_arn      = module.ecs_cluster.task_role_arn
  subnet_ids         = [module.network.private_subnet_id]
  sg_id              = module.security.app_sg_id
  image              = var.app_image
  port               = var.app_port
  tunnel_token_arn   = module.secrets.tunnel_token_arn
  enable_tunnel      = var.enable_tunnel
  min_count          = var.min_tasks
  max_count          = var.max_tasks

  # Los nombres son los que lee backend/config/settings.py.
  environment = merge(
    {
      DJANGO_DEBUG          = "0" # sin depender de que la imagen sea la etapa prod
      DJANGO_ALLOWED_HOSTS  = var.app_hostname
      APP_PUBLIC_URL        = "https://${var.app_hostname}"
      CORS_ALLOWED_ORIGINS  = join(",", var.cors_allowed_origins)
      POSTGRES_HOST         = module.database.address
      POSTGRES_PORT         = tostring(module.database.port)
      POSTGRES_DB           = module.database.db_name
      POSTGRES_SSLMODE      = var.db_sslmode
      COGNITO_ISSUER        = local.cognito_issuer
      COGNITO_JWKS_URL      = coalesce(var.cognito_jwks_url, "${local.cognito_issuer}/.well-known/jwks.json")
      COGNITO_APP_CLIENT_ID = module.cognito.client_id
      COGNITO_USER_POOL_ID  = module.cognito.user_pool_id
    },
    # Solo en Floci: boto3 (cognito_admin) habla con el emulador en vez de con AWS.
    var.aws_endpoint_url == null ? {} : { COGNITO_ENDPOINT_URL = var.aws_endpoint_url },
  )

  secrets = {
    POSTGRES_USER     = "${module.database.master_secret_arn}:username::"
    POSTGRES_PASSWORD = "${module.database.master_secret_arn}:password::"
    DJANGO_SECRET_KEY = aws_secretsmanager_secret.django_secret_key.arn
    REDIS_URL         = aws_secretsmanager_secret.redis_url.arn
  }
}

# ---------------------------------------------------------------- Copia semanal a Glacier
module "backup" {
  source             = "../backup"
  name               = var.name
  cluster_arn        = module.ecs_cluster.cluster_arn
  execution_role_arn = module.ecs_cluster.execution_role_arn
  subnet_ids         = [module.network.private_subnet_id]
  sg_id              = module.security.app_sg_id
  image              = var.backup_image
  kms_key_arn        = module.secrets.kms_key_arn
  db_host            = module.database.address
  db_port            = module.database.port
  db_name            = module.database.db_name
  db_secret_arn      = module.database.master_secret_arn
  force_destroy      = !var.protect_data
}

# ---------------------------------------------------------------- Alarmas
module "monitoring" {
  source           = "../monitoring"
  name             = var.name
  cluster_name     = module.ecs_cluster.cluster_name
  app_service_name = module.app.service_name
  min_tasks        = var.min_tasks
  db_identifier    = module.database.identifier
  cache_id         = module.cache.id
  alarm_email      = var.alarm_email
}
