variable "name" {
  type        = string
  description = "Prefijo para los nombres de los recursos."
}

variable "cidr" {
  type        = string
  description = "CIDR de la VPC."
  default     = "172.16.0.0/16"

  validation {
    condition     = can(cidrhost(var.cidr, 0))
    error_message = "cidr debe ser un CIDR IPv4 válido, por ejemplo 172.16.0.0/16."
  }
}

variable "az" {
  type        = string
  description = "Zona de disponibilidad de la subred pública (NAT) y la privada (app)."
}

variable "data_azs" {
  type        = list(string)
  description = "Zonas de las subredes de datos (RDS + ElastiCache). En AWS real el DB subnet group exige 2 zonas aunque RDS sea Single-AZ."

  validation {
    condition     = length(var.data_azs) >= 1
    error_message = "Indica al menos una zona en data_azs."
  }
}

variable "enable_nacls" {
  type        = bool
  description = "Crear las NACL de la subred privada y de datos. Ponlo en false si el emulador no las soporta."
  default     = true
}

variable "enable_vpc_endpoints" {
  type        = bool
  description = "Crear los VPC endpoints (S3, ECR, Secrets Manager, Logs, SSM). En AWS real los de tipo Interface tienen coste por hora."
  default     = true
}
