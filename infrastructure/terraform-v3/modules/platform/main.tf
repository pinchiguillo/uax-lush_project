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
module "ecs_cluster" {
  source = "../ecs_cluster"
  name   = var.name
  secret_arns = [
    module.database.master_secret_arn,
    module.secrets.tunnel_token_arn,
    module.cache.auth_secret_arn,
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

  environment = {
    DB_HOST        = module.database.address
    DB_PORT        = tostring(module.database.port)
    DB_NAME        = module.database.db_name
    REDIS_HOST     = module.cache.host
    REDIS_PORT     = tostring(module.cache.port)
    REDIS_TLS      = "true"
    COGNITO_ISSUER = module.cognito.issuer
    COGNITO_CLIENT = module.cognito.client_id
    COGNITO_DOMAIN = module.cognito.domain
  }

  secrets = {
    DB_USER        = "${module.database.master_secret_arn}:username::"
    DB_PASSWORD    = "${module.database.master_secret_arn}:password::"
    REDIS_PASSWORD = module.cache.auth_secret_arn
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
