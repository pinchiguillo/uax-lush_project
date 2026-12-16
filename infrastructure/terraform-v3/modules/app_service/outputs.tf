output "service_name" {
  description = "Nombre del servicio ECS."
  value       = aws_ecs_service.this.name
}

output "log_group_name" {
  description = "Grupo de logs de la app."
  value       = aws_cloudwatch_log_group.this.name
}
