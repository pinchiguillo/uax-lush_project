variable "region" {
  description = "Región de AWS."
  type        = string
  default     = "eu-west-1"
}

variable "project" {
  description = "Nombre del proyecto, prefijo de los recursos."
  type        = string
  default     = "lush"
}

variable "environment" {
  description = "Entorno."
  type        = string
  default     = "prod"
}

variable "image_registry" {
  description = "Registro de donde ECS saca la imagen del backend (PUBLISH_REGISTRY). Lo pasa make deploy."
  type        = string
}

variable "image_tag" {
  description = "Tag de la imagen del backend (RELEASE). Lo pasa make deploy."
  type        = string
}

variable "cpu_architecture" {
  description = "Arquitectura de las tareas Fargate. X86_64 coincide con PLATFORM=linux/amd64; ARM64 es más barato y exige construir con PLATFORM=linux/arm64."
  type        = string
  default     = "X86_64"

  validation {
    condition     = contains(["X86_64", "ARM64"], var.cpu_architecture)
    error_message = "cpu_architecture tiene que ser X86_64 o ARM64."
  }
}

variable "vpc_cidr" {
  description = "CIDR de la VPC."
  type        = string
  default     = "10.40.0.0/16"
}

variable "allowed_hosts" {
  description = "Hosts extra que acepta Django (dominio público). El DNS del ALB se añade solo."
  type        = list(string)
  default     = []
}

variable "certificate_arn" {
  description = "ARN de un certificado ACM. Si se pone, el ALB sirve HTTPS y redirige HTTP."
  type        = string
  default     = null
}

# --- Base de datos ---

variable "db_name" {
  type    = string
  default = "backoffice"
}

variable "db_username" {
  type    = string
  default = "backoffice"
}

variable "db_instance_class" {
  description = "Clase de RDS. t4g es Graviton, más barato que t3 con el mismo rendimiento."
  type        = string
  default     = "db.t4g.micro"
}

variable "db_allocated_storage" {
  type    = number
  default = 20
}

variable "db_max_allocated_storage" {
  description = "Tope del autoescalado de almacenamiento de RDS (GiB)."
  type        = number
  default     = 100
}

variable "db_multi_az" {
  description = "Réplica síncrona en otra zona. Doble coste de la instancia; en prod, activado."
  type        = bool
  default     = true
}

# --- Servicio ECS ---

variable "task_cpu" {
  description = "CPU de la tarea Fargate (unidades: 256 = 0.25 vCPU)."
  type        = number
  default     = 256
}

variable "task_memory" {
  description = "Memoria de la tarea Fargate (MiB)."
  type        = number
  default     = 512
}

variable "desired_count" {
  description = "Tareas al crear el servicio. Luego manda el autoescalado."
  type        = number
  default     = 2
}

variable "min_capacity" {
  type    = number
  default = 2
}

variable "max_capacity" {
  type    = number
  default = 6
}

# --- Cognito (Bearer) ---
# El user pool no lo gestiona este Terraform (va con Amplify). Estas tres conectan la API con
# el pool real. Sin default y validadas, para que un valor vacío o mal formado falle en el plan
# y no la tarea al arrancar (ImproperlyConfigured). Van como TF_VAR_cognito_* en make deploy,
# que las exige antes del push.

variable "cognito_issuer" {
  description = "iss de los tokens: la URL del pool, https://cognito-idp.<región>.amazonaws.com/<pool> (COGNITO_ISSUER)."
  type        = string

  validation {
    # Formato exacto (sin comodines): ecs.tf saca de aquí la región y el pool del permiso IAM de la API.
    condition     = can(regex("^https://cognito-idp\\.[a-z0-9-]+\\.amazonaws\\.com/[a-z0-9-]+_[A-Za-z0-9]+$", var.cognito_issuer))
    error_message = "cognito_issuer es obligatoria y debe ser la URL del pool: https://cognito-idp.<región>.amazonaws.com/<pool>."
  }
}

variable "cognito_app_client_id" {
  description = "ID del cliente de la app en Cognito (COGNITO_APP_CLIENT_ID)."
  type        = string

  validation {
    condition     = length(trimspace(var.cognito_app_client_id)) > 0
    error_message = "cognito_app_client_id es obligatoria."
  }
}

variable "cognito_jwks_url" {
  description = "URL del JWKS del pool: <cognito_issuer>/.well-known/jwks.json (COGNITO_JWKS_URL)."
  type        = string

  validation {
    condition     = can(regex("^https://", var.cognito_jwks_url))
    error_message = "cognito_jwks_url es obligatoria y debe empezar por https://."
  }
}
