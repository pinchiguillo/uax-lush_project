output "cluster_arn" {
  description = "ARN del cluster."
  value       = aws_ecs_cluster.this.arn
}

output "cluster_name" {
  description = "Nombre del cluster."
  value       = aws_ecs_cluster.this.name
}

output "execution_role_arn" {
  description = "Rol de ejecución de las tareas."
  value       = aws_iam_role.execution.arn
}

output "task_role_arn" {
  description = "Rol de la tarea de la app."
  value       = aws_iam_role.task.arn
}
