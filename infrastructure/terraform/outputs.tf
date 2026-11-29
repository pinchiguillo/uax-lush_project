output "alb_dns_name" {
  description = "Entrada pública de la API."
  value       = aws_lb.main.dns_name
}

output "rds_endpoint" {
  description = "Endpoint de Postgres (privado, solo accesible desde las tareas)."
  value       = aws_db_instance.postgres.address
}

output "redis_endpoint" {
  description = "Endpoint primario de Valkey (privado, solo accesible desde las tareas)."
  value       = aws_elasticache_replication_group.redis.primary_endpoint_address
}

output "ecs_cluster" {
  value = aws_ecs_cluster.main.name
}
