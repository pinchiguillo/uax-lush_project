variable "name" {
  type        = string
  description = "Prefijo de todos los recursos."
  default     = "almacenes"
}

# ---- Red
variable "cidr" {
  type        = string
  description = "CIDR de la VPC."
  default     = "172.16.0.0/16"
}

variable "az" {
  type        = string
  description = "Zona de la subred pública (NAT) y la privada (app)."
}

variable "data_azs" {
  type        = list(string)
  description = "Zonas de las subredes de datos. En AWS real, 2 (lo exige el DB subnet group)."
}

variable "enable_nacls" {
  type        = bool
  description = "Crear las NACL. false si el emulador no las soporta."
  default     = true
}

variable "enable_vpc_endpoints" {
  type        = bool
  description = "Crear los VPC endpoints (los Interface cuestan por hora en AWS real)."
  default     = true
}

# ---- Protección de datos
variable "protect_data" {
  type        = bool
  description = "true (AWS real) = protección contra borrado, copia final de RDS y secretos recuperables. false (Floci) = se puede destruir todo sin pasos manuales."
  default     = true
}

# ---- App
variable "app_hostname" {
  type        = string
  description = "Hostname público de la app en Cloudflare (para las URLs de login)."
}

variable "app_image" {
  type        = string
  description = "Imagen de la app. Normalmente <url del repositorio ECR>:<etiqueta>."
  default     = "nginxinc/nginx-unprivileged:1.27-alpine" # escucha en 8080; sustituir por la imagen de Django
}

variable "app_port" {
  type        = number
  description = "Puerto de la app dentro de la tarea."
  default     = 8080
}

variable "backup_image" {
  type        = string
  description = "Imagen de la copia semanal."
  default     = "almacenes-backup:1"
}

variable "min_tasks" {
  type        = number
  description = "Mínimo de tareas (cada una es una réplica del túnel)."
  default     = 2
}

variable "max_tasks" {
  type        = number
  description = "Máximo de tareas del autoescalado."
  default     = 6

  validation {
    condition     = var.max_tasks >= 1
    error_message = "max_tasks debe ser al menos 1."
  }
}

# ---- Cloudflare
variable "enable_tunnel" {
  type        = bool
  description = "false = probar sin Cloudflare (no se crea el contenedor cloudflared)."
  default     = true
}

variable "cloudflare_tunnel_token" {
  type        = string
  description = "Token del túnel. Por TF_VAR_cloudflare_tunnel_token o, en la VM de Floci, en envs/floci/tunnel.auto.tfvars (600, fuera de Git); nunca en el repo."
  sensitive   = true
  default     = "sin-tunel"
}

# ---- Datos
variable "db_instance_class" {
  type        = string
  description = "Tamaño de la instancia RDS."
  default     = "db.t4g.medium"
}

variable "db_multi_az" {
  type        = bool
  description = "RDS Multi-AZ (necesita 2 zonas en data_azs)."
  default     = false
}

variable "cache_node_type" {
  type        = string
  description = "Tamaño del nodo de ElastiCache."
  default     = "cache.t4g.micro"
}

# ---- Alarmas
variable "alarm_email" {
  type        = string
  description = "Correo que recibe las alarmas. Vacío = sin suscripción."
  default     = ""
}

# ---- Backend (variables de backend/config/settings.py)
variable "cors_allowed_origins" {
  type        = list(string)
  description = "Orígenes de los frontends que pueden llamar a la API (https://...)."
  default     = []
}

variable "db_sslmode" {
  type        = string
  description = "sslmode de Postgres: require en RDS; prefer si el emulador no ofrece TLS."
  default     = "require"
}

variable "cache_tls" {
  type        = bool
  description = "rediss:// (TLS, ElastiCache real) o redis:// (emulador sin TLS)."
  default     = true
}

variable "cache_auth" {
  type        = bool
  description = "Mandar el token AUTH a la caché. false si el emulador no la protege (redis-py falla si se manda)."
  default     = true
}

variable "cache_host" {
  type        = string
  description = "Host de la caché visto desde la tarea. null = el endpoint del módulo (en Floci devuelve localhost, que no sirve)."
  default     = null
}

variable "cognito_issuer" {
  type        = string
  description = "`iss` de los tokens. null = el de AWS (https://cognito-idp.<región>.amazonaws.com/<pool>)."
  default     = null
}

variable "cognito_jwks_url" {
  type        = string
  description = "URL del JWKS alcanzable desde la tarea. null = <issuer>/.well-known/jwks.json."
  default     = null
}

variable "aws_endpoint_url" {
  type        = string
  description = "Endpoint de la API de AWS para el backend (Floci). null = AWS real."
  default     = null
}

variable "cognito_allow_self_signup" {
  type        = bool
  description = "Alta desde el frontend (SignUp). false = solo altas por un administrador."
  default     = false
}
