variable "name" {
  type        = string
  description = "Identificador de la instancia RDS y del subnet group."
}

variable "subnet_ids" {
  type        = list(string)
  description = "Subredes de datos."
}

variable "sg_id" {
  type        = string
  description = "Security group de RDS."
}

variable "kms_key_id" {
  type        = string
  description = "ARN de la clave KMS (disco y secreto de la contraseña)."
}

variable "multi_az" {
  type        = bool
  description = "Réplica síncrona en otra zona (necesita 2 zonas de datos)."
  default     = false
}

variable "instance_class" {
  type        = string
  description = "Tamaño de la instancia."
  default     = "db.t4g.medium"
}

variable "engine_version" {
  type        = string
  description = "Versión mayor de PostgreSQL."
  default     = "16"
}

variable "db_name" {
  type        = string
  description = "Nombre de la base de datos inicial."
  default     = "almacenes"
}

variable "username" {
  type        = string
  description = "Usuario administrador."
  default     = "almacenes_admin"
}

variable "allocated_storage" {
  type        = number
  description = "Disco inicial en GB."
  default     = 20
}

variable "max_allocated_storage" {
  type        = number
  description = "Límite de autoescalado del disco en GB."
  default     = 100
}

variable "backup_retention_days" {
  type        = number
  description = "Días de copias automáticas diarias (1 a 35)."
  default     = 7

  validation {
    condition     = var.backup_retention_days >= 1 && var.backup_retention_days <= 35
    error_message = "Debe estar entre 1 y 35."
  }
}

variable "deletion_protection" {
  type        = bool
  description = "Impide borrar la instancia por error."
  default     = true
}

variable "skip_final_snapshot" {
  type        = bool
  description = "No crear copia final al borrar la instancia."
  default     = false
}
