output "vpc_id" {
  value = module.platform.vpc_id
}

output "nat_public_ip" {
  value = module.platform.nat_public_ip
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
