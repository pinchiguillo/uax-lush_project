output "vpc_id" {
  description = "ID de la VPC."
  value       = module.network.vpc_id
}

output "private_subnet_id" {
  description = "Subred privada (para lanzar tareas a mano)."
  value       = module.network.private_subnet_id
}

output "nat_public_ip" {
  description = "IP pública de salida de las tareas."
  value       = module.network.nat_public_ip
}

output "app_sg_id" {
  description = "Security group de las tareas."
  value       = module.security.app_sg_id
}

output "cluster_name" {
  description = "Cluster ECS."
  value       = module.ecs_cluster.cluster_name
}

output "ecr_repository_urls" {
  description = "Repositorios ECR (app, backup)."
  value       = module.ecr.repository_urls
}

output "cognito_domain" {
  description = "Dominio del login de Cognito."
  value       = module.cognito.domain
}

output "db_endpoint" {
  description = "Endpoint de RDS."
  value       = "${module.database.address}:${module.database.port}"
}

output "cache_endpoint" {
  description = "Endpoint de ElastiCache."
  value       = "${module.cache.host}:${module.cache.port}"
}

output "backup_bucket" {
  description = "Bucket de las copias semanales."
  value       = module.backup.bucket
}

output "backup_task_definition" {
  description = "Task definition de la copia semanal."
  value       = module.backup.task_definition_arn
}
