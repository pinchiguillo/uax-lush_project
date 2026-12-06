output "bucket" {
  description = "Bucket de las copias."
  value       = aws_s3_bucket.this.bucket
}

output "task_definition_arn" {
  description = "Task definition de la copia (para lanzarla a mano con ecs run-task)."
  value       = aws_ecs_task_definition.this.arn
}

output "schedule_name" {
  description = "Nombre de la programación semanal."
  value       = aws_scheduler_schedule.weekly.name
}
