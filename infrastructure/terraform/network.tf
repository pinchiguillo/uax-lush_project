data "aws_availability_zones" "available" {
  state = "available"
}

locals {
  name  = "${var.project}-${var.environment}"
  azs   = slice(data.aws_availability_zones.available.names, 0, 2)
  https = var.certificate_arn != null
}

# VPC de 2 zonas: subredes públicas para el ALB y privadas para las tareas y RDS.
# Un solo NAT gateway (no uno por zona) para no pagar dos: si cae la zona del NAT,
# las tareas pierden salida a internet, pero siguen atendiendo tráfico entrante.
module "vpc" {
  source  = "terraform-aws-modules/vpc/aws"
  version = "~> 6.7"

  name = local.name
  cidr = var.vpc_cidr
  azs  = local.azs

  public_subnets  = [for i, _ in local.azs : cidrsubnet(var.vpc_cidr, 8, i)]
  private_subnets = [for i, _ in local.azs : cidrsubnet(var.vpc_cidr, 8, i + 10)]

  enable_nat_gateway = true
  single_nat_gateway = true

  enable_dns_hostnames = true
  enable_dns_support   = true
}
