variable "name" {
  type        = string
  description = "Prefijo para los nombres de los recursos."
}

variable "cloudflare_tunnel_token" {
  type        = string
  description = "Token del túnel de Cloudflare."
  sensitive   = true
}

variable "recovery_window_in_days" {
  type        = number
  description = "Días que Secrets Manager conserva un secreto borrado. 0 = borrado inmediato (útil en el emulador)."
  default     = 7

  validation {
    condition     = var.recovery_window_in_days == 0 || (var.recovery_window_in_days >= 7 && var.recovery_window_in_days <= 30)
    error_message = "Debe ser 0 o un valor entre 7 y 30."
  }
}

variable "kms_deletion_window_days" {
  type        = number
  description = "Días de espera antes de borrar la clave KMS (7 a 30)."
  default     = 30

  validation {
    condition     = var.kms_deletion_window_days >= 7 && var.kms_deletion_window_days <= 30
    error_message = "Debe estar entre 7 y 30."
  }
}
