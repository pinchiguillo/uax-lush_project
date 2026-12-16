variable "name" {
  type        = string
  description = "Nombre del user pool y prefijo del dominio de login."
}

variable "callback_urls" {
  type        = list(string)
  description = "URLs de retorno tras el login (OAuth2)."
}

variable "logout_urls" {
  type        = list(string)
  description = "URLs de retorno tras cerrar sesión."
}

variable "groups" {
  type        = list(string)
  description = "Grupos (roles) de usuarios."
  default     = ["admin", "operario", "lectura"]
}
