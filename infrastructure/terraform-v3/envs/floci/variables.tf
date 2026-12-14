variable "name" {
  type        = string
  description = "Prefijo de todos los recursos."
  default     = "almacenes"
}

variable "az" {
  type        = string
  description = "Zona de la subred pública y la privada."
  default     = "us-east-1a"
}

variable "data_azs" {
  type        = list(string)
  description = "Zonas de las subredes de datos (en Floci basta una)."
  default     = ["us-east-1a"]
}

variable "app_hostname" {
  type        = string
  description = "Hostname público de la app en Cloudflare."
  default     = "app.tudominio.com"
}

variable "app_image" {
  type        = string
  description = "Imagen de la app."
  default     = "nginxinc/nginx-unprivileged:1.27-alpine"
}

variable "app_port" {
  type        = number
  description = "Puerto de la app."
  default     = 8080
}

variable "backup_image" {
  type        = string
  description = "Imagen de la copia semanal (docker build -t almacenes-backup:1 ../../backup-image)."
  default     = "almacenes-backup:1"
}

variable "enable_tunnel" {
  type        = bool
  description = "false = probar sin Cloudflare."
  default     = false
}

variable "cloudflare_tunnel_token" {
  type        = string
  description = "Token del túnel (solo si enable_tunnel = true)."
  sensitive   = true
  default     = "sin-tunel"
}

variable "enable_nacls" {
  type        = bool
  description = "Crear las NACL. Pon false si Floci da error con aws_network_acl."
  default     = true
}

variable "alarm_email" {
  type        = string
  description = "Correo de las alarmas (en Floci no se envía)."
  default     = ""
}
