variable "name" {
  type        = string
  description = "Prefijo de los repositorios (quedan como <name>/<repositorio>)."
}

variable "repositories" {
  type        = list(string)
  description = "Repositorios a crear."
  default     = ["app", "backup"]
}

variable "kms_key_arn" {
  type        = string
  description = "Clave KMS con la que se cifran las imágenes."
}

variable "image_tag_mutability" {
  type        = string
  description = "MUTABLE permite repetir una etiqueta (p. ej. dev). IMMUTABLE lo impide (recomendado en producción)."
  default     = "MUTABLE"

  validation {
    condition     = contains(["MUTABLE", "IMMUTABLE"], var.image_tag_mutability)
    error_message = "Debe ser MUTABLE o IMMUTABLE."
  }
}

variable "keep_last_images" {
  type        = number
  description = "Número de imágenes que se conservan por repositorio."
  default     = 20
}

variable "force_delete" {
  type        = bool
  description = "Permite borrar el repositorio aunque tenga imágenes."
  default     = false
}
