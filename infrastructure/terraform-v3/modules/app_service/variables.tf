variable "name" {
  type        = string
  description = "Nombre del servicio y de la task definition."
}

variable "cluster_arn" {
  type        = string
  description = "ARN del cluster ECS."
}

variable "execution_role_arn" {
  type        = string
  description = "Rol de ejecución de las tareas."
}

variable "task_role_arn" {
  type        = string
  description = "Rol de la tarea."
}

variable "subnet_ids" {
  type        = list(string)
  description = "Subredes privadas donde corren las tareas."
}

variable "sg_id" {
  type        = string
  description = "Security group de las tareas."
}

variable "image" {
  type        = string
  description = "Imagen de la app (idealmente del repositorio ECR)."
}

variable "port" {
  type        = number
  description = "Puerto en el que escucha la app dentro de la tarea."

  validation {
    condition     = var.port > 0 && var.port < 65536
    error_message = "El puerto debe estar entre 1 y 65535."
  }
}

variable "cloudflared_image" {
  type        = string
  description = "Imagen del conector del túnel (versión fija, nunca latest)."
  default     = "cloudflare/cloudflared:2025.10.0"
}

variable "tunnel_token_arn" {
  type        = string
  description = "ARN del secreto con el token del túnel."
}

variable "enable_tunnel" {
  type        = bool
  description = "false = sin contenedor cloudflared (para probar sin cuenta de Cloudflare)."
  default     = true
}

variable "cpu" {
  type        = number
  description = "CPU de la tarea (unidades Fargate)."
  default     = 512
}

variable "memory" {
  type        = number
  description = "Memoria de la tarea en MB."
  default     = 1024
}

variable "environment" {
  type        = map(string)
  description = "Variables de entorno de la app (no sensibles)."
  default     = {}
}

variable "secrets" {
  type        = map(string)
  description = "Variables sensibles: NOMBRE => ARN del secreto (o ARN:clave::)."
  default     = {}
}

variable "min_count" {
  type        = number
  description = "Mínimo de tareas (cada una es una réplica del túnel)."

  validation {
    condition     = var.min_count >= 1
    error_message = "Debe haber al menos 1 tarea."
  }
}

variable "max_count" {
  type        = number
  description = "Máximo de tareas del autoescalado."
}

variable "cpu_target" {
  type        = number
  description = "CPU media objetivo (%) del autoescalado."
  default     = 60
}

variable "log_retention_days" {
  type        = number
  description = "Días que se conservan los logs."
  default     = 30
}
