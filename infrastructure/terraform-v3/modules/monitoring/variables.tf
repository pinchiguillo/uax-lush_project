variable "name" {
  type        = string
  description = "Prefijo para los nombres de las alarmas y del topic."
}

variable "cluster_name" {
  type        = string
  description = "Nombre del cluster ECS."
}

variable "app_service_name" {
  type        = string
  description = "Nombre del servicio ECS de la app."
}

variable "min_tasks" {
  type        = number
  description = "Mínimo esperado de tareas; por debajo salta la alarma."
}

variable "db_identifier" {
  type        = string
  description = "Identificador de la instancia RDS."
}

variable "cache_id" {
  type        = string
  description = "ID del replication group de ElastiCache."
}

variable "alarm_email" {
  type        = string
  description = "Correo que recibe las alarmas. Vacío = sin suscripción."
  default     = ""
}
