variable "name" {
  type        = string
  description = "Prefijo para los nombres de los recursos."
}

variable "cluster_arn" {
  type        = string
  description = "ARN del cluster ECS donde corre la tarea."
}

variable "execution_role_arn" {
  type        = string
  description = "Rol de ejecución de la tarea."
}

variable "subnet_ids" {
  type        = list(string)
  description = "Subredes privadas donde corre la tarea."
}

variable "sg_id" {
  type        = string
  description = "Security group de la tarea (necesita llegar a RDS)."
}

variable "image" {
  type        = string
  description = "Imagen de la copia (pg_dump | gzip | aws s3 cp)."
}

variable "kms_key_arn" {
  type        = string
  description = "Clave KMS del bucket."
}

variable "db_host" {
  type        = string
  description = "Host de RDS."
}

variable "db_port" {
  type        = number
  description = "Puerto de RDS."
}

variable "db_name" {
  type        = string
  description = "Base de datos de la que se hace la copia."
}

variable "db_secret_arn" {
  type        = string
  description = "Secreto con usuario y contraseña de RDS."
}

variable "schedule" {
  type        = string
  description = "Programación de la copia (por defecto domingos a las 03:00)."
  default     = "cron(0 3 ? * SUN *)"
}

variable "retention_days" {
  type        = number
  description = "Días que se conservan las copias antes de borrarse."
  default     = 365

  validation {
    condition     = var.retention_days >= 180
    error_message = "Deep Archive cobra un mínimo de 180 días; usa 180 o más."
  }
}

variable "force_destroy" {
  type        = bool
  description = "Permite borrar el bucket aunque tenga copias dentro."
  default     = false
}
