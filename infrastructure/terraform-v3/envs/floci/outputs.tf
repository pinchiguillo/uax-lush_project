output "vpc_id" {
  value = module.platform.vpc_id
}

output "private_subnet_id" {
  value = module.platform.private_subnet_id
}

output "app_sg_id" {
  value = module.platform.app_sg_id
}

output "cluster_name" {
  value = module.platform.cluster_name
}

output "ecr_repository_urls" {
  value = module.platform.ecr_repository_urls
}

output "cognito_domain" {
  value = module.platform.cognito_domain
}

output "db_endpoint" {
  value = module.platform.db_endpoint
}

output "cache_endpoint" {
  value = module.platform.cache_endpoint
}

output "backup_bucket" {
  value = module.platform.backup_bucket
}

output "backup_task_definition" {
  value = module.platform.backup_task_definition
}
