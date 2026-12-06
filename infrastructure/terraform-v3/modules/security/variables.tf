variable "name" {
  type        = string
  description = "Prefijo para los nombres de los recursos."
}

variable "vpc_id" {
  type        = string
  description = "VPC donde se crean los security groups."
}

variable "vpc_cidr" {
  type        = string
  description = "CIDR de la VPC (para permitir el DNS interno)."
}
