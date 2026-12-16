module "platform" {
  source = "../../modules/platform"

  name     = var.name
  az       = var.az
  data_azs = var.data_azs

  protect_data = true

  app_hostname            = var.app_hostname
  app_image               = var.app_image
  app_port                = var.app_port
  backup_image            = var.backup_image
  enable_tunnel           = true
  cloudflare_tunnel_token = var.cloudflare_tunnel_token
  db_multi_az             = var.db_multi_az
  alarm_email             = var.alarm_email
}
