# Red de una zona, igual que el diagrama:
#
#   public   -> solo el NAT Gateway (salida a Internet por el Internet Gateway)
#   private  -> tareas ECS (app + cloudflared). NACL propia.
#   data     -> RDS + ElastiCache. Sin ruta a Internet. NACL propia.
#
# Nadie entra desde Internet: cloudflared abre la conexión hacia Cloudflare (salida).

data "aws_region" "current" {}

locals {
  public_cidr  = cidrsubnet(var.cidr, 8, 0)                                    # 172.16.0.0/24
  private_cidr = cidrsubnet(var.cidr, 8, 10)                                   # 172.16.10.0/24
  data_cidrs   = [for i, az in var.data_azs : cidrsubnet(var.cidr, 8, 20 + i)] # 172.16.20.0/24 (, 172.16.21.0/24)
}

# ---------------------------------------------------------------- VPC
resource "aws_vpc" "this" {
  cidr_block           = var.cidr
  enable_dns_support   = true
  enable_dns_hostnames = true
  tags                 = { Name = var.name }
}

# ---------------------------------------------------------------- Subredes
resource "aws_subnet" "public" {
  vpc_id            = aws_vpc.this.id
  availability_zone = var.az
  cidr_block        = local.public_cidr
  tags              = { Name = "${var.name}-public" }
}

resource "aws_subnet" "private" {
  vpc_id            = aws_vpc.this.id
  availability_zone = var.az
  cidr_block        = local.private_cidr
  tags              = { Name = "${var.name}-private" }
}

resource "aws_subnet" "data" {
  count             = length(var.data_azs)
  vpc_id            = aws_vpc.this.id
  availability_zone = var.data_azs[count.index]
  cidr_block        = local.data_cidrs[count.index]
  tags              = { Name = "${var.name}-data-${count.index}" }
}

# ---------------------------------------------------------------- Salida a Internet
resource "aws_internet_gateway" "this" {
  vpc_id = aws_vpc.this.id
  tags   = { Name = var.name }
}

resource "aws_eip" "nat" {
  domain = "vpc"
  tags   = { Name = "${var.name}-nat" }
}

resource "aws_nat_gateway" "this" {
  allocation_id = aws_eip.nat.id
  subnet_id     = aws_subnet.public.id
  tags          = { Name = var.name }
  depends_on    = [aws_internet_gateway.this]
}

# ---------------------------------------------------------------- Route tables
resource "aws_route_table" "public" {
  vpc_id = aws_vpc.this.id
  tags   = { Name = "${var.name}-public" }

  route {
    cidr_block = "0.0.0.0/0"
    gateway_id = aws_internet_gateway.this.id
  }
}

resource "aws_route_table" "private" {
  vpc_id = aws_vpc.this.id
  tags   = { Name = "${var.name}-private" }

  route {
    cidr_block     = "0.0.0.0/0"
    nat_gateway_id = aws_nat_gateway.this.id
  }
}

resource "aws_route_table" "data" {
  vpc_id = aws_vpc.this.id # sin ruta a Internet
  tags   = { Name = "${var.name}-data" }
}

resource "aws_route_table_association" "public" {
  subnet_id      = aws_subnet.public.id
  route_table_id = aws_route_table.public.id
}

resource "aws_route_table_association" "private" {
  subnet_id      = aws_subnet.private.id
  route_table_id = aws_route_table.private.id
}

resource "aws_route_table_association" "data" {
  count          = length(var.data_azs)
  subnet_id      = aws_subnet.data[count.index].id
  route_table_id = aws_route_table.data.id
}

# ---------------------------------------------------------------- NACL (sin estado: hay que permitir también la vuelta)
locals {
  # Subred privada (ECS): habla con la VPC, sale a Cloudflare (443 y 7844) y resuelve DNS.
  private_nacl_ingress = [
    { rule_no = 100, protocol = "-1", from = 0, to = 0, cidr = var.cidr },
    { rule_no = 110, protocol = "tcp", from = 1024, to = 65535, cidr = "0.0.0.0/0" }, # respuestas de Internet
    { rule_no = 120, protocol = "udp", from = 1024, to = 65535, cidr = "0.0.0.0/0" }, # respuestas QUIC
  ]
  private_nacl_egress = [
    { rule_no = 100, protocol = "-1", from = 0, to = 0, cidr = var.cidr },
    { rule_no = 110, protocol = "tcp", from = 443, to = 443, cidr = "0.0.0.0/0" },
    { rule_no = 120, protocol = "tcp", from = 7844, to = 7844, cidr = "0.0.0.0/0" }, # cloudflared (http2)
    { rule_no = 130, protocol = "udp", from = 7844, to = 7844, cidr = "0.0.0.0/0" }, # cloudflared (quic)
    { rule_no = 140, protocol = "udp", from = 53, to = 53, cidr = "0.0.0.0/0" },
    { rule_no = 150, protocol = "tcp", from = 53, to = 53, cidr = "0.0.0.0/0" },
  ]

  # Subred de datos: solo la subred privada entra, y solo a PostgreSQL y Valkey.
  data_nacl_ingress = [
    { rule_no = 100, protocol = "tcp", from = 5432, to = 5432, cidr = local.private_cidr },
    { rule_no = 110, protocol = "tcp", from = 6379, to = 6379, cidr = local.private_cidr },
  ]
  data_nacl_egress = [
    { rule_no = 100, protocol = "tcp", from = 1024, to = 65535, cidr = local.private_cidr },
  ]
}

resource "aws_network_acl" "private" {
  count      = var.enable_nacls ? 1 : 0
  vpc_id     = aws_vpc.this.id
  subnet_ids = [aws_subnet.private.id]
  tags       = { Name = "${var.name}-private" }

  dynamic "ingress" {
    for_each = local.private_nacl_ingress
    content {
      rule_no    = ingress.value.rule_no
      action     = "allow"
      protocol   = ingress.value.protocol
      from_port  = ingress.value.from
      to_port    = ingress.value.to
      cidr_block = ingress.value.cidr
    }
  }

  dynamic "egress" {
    for_each = local.private_nacl_egress
    content {
      rule_no    = egress.value.rule_no
      action     = "allow"
      protocol   = egress.value.protocol
      from_port  = egress.value.from
      to_port    = egress.value.to
      cidr_block = egress.value.cidr
    }
  }
}

resource "aws_network_acl" "data" {
  count      = var.enable_nacls ? 1 : 0
  vpc_id     = aws_vpc.this.id
  subnet_ids = aws_subnet.data[*].id
  tags       = { Name = "${var.name}-data" }

  dynamic "ingress" {
    for_each = local.data_nacl_ingress
    content {
      rule_no    = ingress.value.rule_no
      action     = "allow"
      protocol   = ingress.value.protocol
      from_port  = ingress.value.from
      to_port    = ingress.value.to
      cidr_block = ingress.value.cidr
    }
  }

  dynamic "egress" {
    for_each = local.data_nacl_egress
    content {
      rule_no    = egress.value.rule_no
      action     = "allow"
      protocol   = egress.value.protocol
      from_port  = egress.value.from
      to_port    = egress.value.to
      cidr_block = egress.value.cidr
    }
  }
}

# ---------------------------------------------------------------- VPC endpoints (el tráfico a AWS no sale a Internet)
resource "aws_security_group" "endpoints" {
  count       = var.enable_vpc_endpoints ? 1 : 0
  name        = "${var.name}-vpce"
  description = "Entrada HTTPS desde la VPC hacia los VPC endpoints"
  vpc_id      = aws_vpc.this.id
}

resource "aws_vpc_security_group_ingress_rule" "endpoints_https" {
  count             = var.enable_vpc_endpoints ? 1 : 0
  security_group_id = aws_security_group.endpoints[0].id
  description       = "HTTPS desde la VPC"
  cidr_ipv4         = var.cidr
  from_port         = 443
  to_port           = 443
  ip_protocol       = "tcp"
}

resource "aws_vpc_endpoint" "s3" {
  count             = var.enable_vpc_endpoints ? 1 : 0
  vpc_id            = aws_vpc.this.id
  service_name      = "com.amazonaws.${data.aws_region.current.region}.s3"
  vpc_endpoint_type = "Gateway"
  route_table_ids   = [aws_route_table.private.id]
}

resource "aws_vpc_endpoint" "interface" {
  for_each            = var.enable_vpc_endpoints ? toset(["ecr.api", "ecr.dkr", "secretsmanager", "logs", "ssmmessages"]) : toset([])
  vpc_id              = aws_vpc.this.id
  service_name        = "com.amazonaws.${data.aws_region.current.region}.${each.key}"
  vpc_endpoint_type   = "Interface"
  subnet_ids          = [aws_subnet.private.id]
  security_group_ids  = [aws_security_group.endpoints[0].id]
  private_dns_enabled = true
}
