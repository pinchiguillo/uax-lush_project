variable "region" {
  type        = string
  description = "Región de AWS."
  default     = "eu-west-1"
}

variable "name" {
  type        = string
  description = "Prefijo de todos los recursos."
  default     = "almacenes"
}

variable "az" {
  type        = string
  description = "Zona de la subred pública y la privada."
  default     = "eu-west-1a"
}

variable "data_azs" {
  type        = list(string)
  description = "Zonas de las subredes de datos (2: lo exige el DB subnet group)."
  default     = ["eu-west-1a", "eu-west-1b"]
}

variable "app_hostname" {
  type        = string
  description = "Hostname público de la app en Cloudflare."
}

variable "app_image" {
  type        = string
  description = "Imagen de la app, normalmente <url ECR>:<etiqueta>."
}

variable "app_port" {
  type        = number
  description = "Puerto de la app."
  default     = 8000
}

variable "backup_image" {
  type        = string
  description = "Imagen de la copia semanal, normalmente <url ECR>:<etiqueta>."
}

variable "cloudflare_tunnel_token" {
  type        = string
  description = "Token del túnel. Pásalo con TF_VAR_cloudflare_tunnel_token."
  sensitive   = true
}

variable "db_multi_az" {
  type        = bool
  description = "RDS Multi-AZ."
  default     = false
}

variable "alarm_email" {
  type        = string
  description = "Correo que recibe las alarmas."
}
