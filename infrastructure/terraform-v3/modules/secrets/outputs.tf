output "kms_key_arn" {
  description = "ARN de la clave KMS compartida."
  value       = aws_kms_key.this.arn
}

output "tunnel_token_arn" {
  description = "ARN del secreto con el token del túnel."
  value       = aws_secretsmanager_secret.tunnel_token.arn
}
