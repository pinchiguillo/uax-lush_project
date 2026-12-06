# Clave KMS compartida (RDS, ElastiCache, S3, ECR, secretos) y token del túnel de Cloudflare.

resource "aws_kms_key" "this" {
  description             = "${var.name} - secretos, RDS, ElastiCache, S3 y ECR"
  enable_key_rotation     = true
  deletion_window_in_days = var.kms_deletion_window_days
}

resource "aws_kms_alias" "this" {
  name          = "alias/${var.name}"
  target_key_id = aws_kms_key.this.key_id
}

resource "aws_secretsmanager_secret" "tunnel_token" {
  name                    = "${var.name}/cloudflare-tunnel-token"
  description             = "Token del túnel de Cloudflare (cloudflared)"
  kms_key_id              = aws_kms_key.this.arn
  recovery_window_in_days = var.recovery_window_in_days
}

resource "aws_secretsmanager_secret_version" "tunnel_token" {
  secret_id     = aws_secretsmanager_secret.tunnel_token.id
  secret_string = var.cloudflare_tunnel_token
}
