output "user_pool_id" {
  description = "ID del user pool."
  value       = aws_cognito_user_pool.this.id
}

output "client_id" {
  description = "ID del app client."
  value       = aws_cognito_user_pool_client.web.id
}

output "domain" {
  description = "Dominio del login gestionado."
  value       = aws_cognito_user_pool_domain.this.domain
}

output "issuer" {
  description = "Issuer OIDC para validar los tokens en la app."
  value       = "https://cognito-idp.${data.aws_region.current.region}.amazonaws.com/${aws_cognito_user_pool.this.id}"
}
