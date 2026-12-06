# Security groups encadenados y con mínimo privilegio.
#   app   -> sin entrada (cloudflared va en la misma tarea y habla por localhost).
#            Salida: HTTPS, túnel de Cloudflare, DNS, PostgreSQL y Valkey. Nada más.
#   cache -> solo acepta a la app en 6379.
#   rds   -> solo acepta a la app en 5432.

resource "aws_security_group" "app" {
  name        = "${var.name}-app"
  description = "Tareas app + cloudflared. Sin entrada; salida restringida."
  vpc_id      = var.vpc_id
}

resource "aws_security_group" "cache" {
  name        = "${var.name}-cache"
  description = "ElastiCache: solo desde la app"
  vpc_id      = var.vpc_id
}

resource "aws_security_group" "rds" {
  name        = "${var.name}-rds"
  description = "RDS PostgreSQL: solo desde la app"
  vpc_id      = var.vpc_id
}

# ---- Salida de la app hacia direcciones IP
locals {
  app_egress_cidr = {
    https      = { protocol = "tcp", port = 443, cidr = "0.0.0.0/0", description = "HTTPS (AWS y descargas)" }
    tunnel_tcp = { protocol = "tcp", port = 7844, cidr = "0.0.0.0/0", description = "Túnel Cloudflare (http2)" }
    tunnel_udp = { protocol = "udp", port = 7844, cidr = "0.0.0.0/0", description = "Túnel Cloudflare (quic)" }
    dns_udp    = { protocol = "udp", port = 53, cidr = var.vpc_cidr, description = "DNS de la VPC" }
    dns_tcp    = { protocol = "tcp", port = 53, cidr = var.vpc_cidr, description = "DNS de la VPC" }
  }
}

resource "aws_vpc_security_group_egress_rule" "app_cidr" {
  for_each          = local.app_egress_cidr
  security_group_id = aws_security_group.app.id
  description       = each.value.description
  cidr_ipv4         = each.value.cidr
  from_port         = each.value.port
  to_port           = each.value.port
  ip_protocol       = each.value.protocol
}

# ---- Salida de la app hacia datos (referencias entre grupos)
resource "aws_vpc_security_group_egress_rule" "app_to_rds" {
  security_group_id            = aws_security_group.app.id
  description                  = "PostgreSQL"
  referenced_security_group_id = aws_security_group.rds.id
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
}

resource "aws_vpc_security_group_egress_rule" "app_to_cache" {
  security_group_id            = aws_security_group.app.id
  description                  = "Valkey"
  referenced_security_group_id = aws_security_group.cache.id
  from_port                    = 6379
  to_port                      = 6379
  ip_protocol                  = "tcp"
}

# ---- Entrada a datos
resource "aws_vpc_security_group_ingress_rule" "rds_from_app" {
  security_group_id            = aws_security_group.rds.id
  description                  = "PostgreSQL desde la app"
  referenced_security_group_id = aws_security_group.app.id
  from_port                    = 5432
  to_port                      = 5432
  ip_protocol                  = "tcp"
}

resource "aws_vpc_security_group_ingress_rule" "cache_from_app" {
  security_group_id            = aws_security_group.cache.id
  description                  = "Valkey desde la app"
  referenced_security_group_id = aws_security_group.app.id
  from_port                    = 6379
  to_port                      = 6379
  ip_protocol                  = "tcp"
}
