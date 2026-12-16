module "platform" {
  source = "../../modules/platform"

  name     = var.name
  az       = var.az
  data_azs = var.data_azs

  enable_nacls = var.enable_nacls

  # En Floci se puede destruir todo sin pasos manuales (sin protección de borrado).
  protect_data = false

  app_hostname            = var.app_hostname
  app_image               = var.app_image
  app_port                = var.app_port
  backup_image            = var.backup_image
  enable_tunnel           = var.enable_tunnel
  cloudflare_tunnel_token = var.cloudflare_tunnel_token
  alarm_email             = var.alarm_email

  # Backend: lo que en Floci no coincide con AWS (ver terraform.tfvars.example).
  cors_allowed_origins      = var.cors_allowed_origins
  db_sslmode                = var.db_sslmode
  cache_tls                 = var.cache_tls
  cache_auth                = var.cache_auth
  cache_host                = var.cache_host
  cognito_issuer            = var.cognito_issuer
  cognito_jwks_url          = var.cognito_jwks_url
  aws_endpoint_url          = var.aws_endpoint_url
  cognito_allow_self_signup = var.cognito_allow_self_signup
}
