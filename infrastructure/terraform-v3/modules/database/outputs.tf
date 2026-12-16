output "address" {
  description = "Host de la base de datos."
  value       = aws_db_instance.this.address
}

output "port" {
  description = "Puerto de la base de datos."
  value       = aws_db_instance.this.port
}

output "db_name" {
  description = "Nombre de la base de datos."
  value       = aws_db_instance.this.db_name
}

output "identifier" {
  description = "Identificador de la instancia (para las alarmas)."
  value       = aws_db_instance.this.identifier
}

output "master_secret_arn" {
  description = "ARN del secreto con usuario y contraseña (JSON: username, password)."
  value       = aws_db_instance.this.master_user_secret[0].secret_arn
}
