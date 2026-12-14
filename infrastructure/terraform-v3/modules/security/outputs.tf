output "app_sg_id" {
  description = "Security group de las tareas ECS (app y backup)."
  value       = aws_security_group.app.id
}

output "cache_sg_id" {
  description = "Security group de ElastiCache."
  value       = aws_security_group.cache.id
}

output "rds_sg_id" {
  description = "Security group de RDS."
  value       = aws_security_group.rds.id
}
