output "host" {
  description = "Endpoint primario de la caché."
  value       = aws_elasticache_replication_group.this.primary_endpoint_address
}

output "port" {
  description = "Puerto de la caché."
  value       = aws_elasticache_replication_group.this.port
}

output "auth_secret_arn" {
  description = "ARN del secreto con el token AUTH."
  value       = aws_secretsmanager_secret.auth.arn
}

output "id" {
  description = "ID del replication group (para las alarmas)."
  value       = aws_elasticache_replication_group.this.id
}
