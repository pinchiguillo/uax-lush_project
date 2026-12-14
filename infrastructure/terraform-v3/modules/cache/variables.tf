variable "name" {
  type        = string
  description = "Prefijo para los nombres de los recursos."
}

variable "subnet_ids" {
  type        = list(string)
  description = "Subredes de datos."
}

variable "sg_id" {
  type        = string
  description = "Security group de ElastiCache."
}

variable "kms_key_arn" {
  type        = string
  description = "Clave KMS para el disco y el secreto."
}

variable "node_type" {
  type        = string
  description = "Tamaño del nodo."
  default     = "cache.t4g.micro"
}

variable "engine_version" {
  type        = string
  description = "Versión de Valkey."
  default     = "8.0"
}

variable "num_nodes" {
  type        = number
  description = "Número de nodos. Con más de 1 se activa el failover automático (necesita 2 zonas)."
  default     = 1

  validation {
    condition     = var.num_nodes >= 1 && var.num_nodes <= 6
    error_message = "Debe estar entre 1 y 6."
  }
}

variable "recovery_window_in_days" {
  type        = number
  description = "Días que Secrets Manager conserva el secreto borrado. 0 = borrado inmediato."
  default     = 7
}
