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
  description = "Dominios públicos de la API que acepta Django (ALLOWED_HOSTS), separados por comas. 127.0.0.1 y el DNS del ALB se añaden solos."
  # Cadena y no lista, como cors_allowed_origins: es el formato de Django y se escribe sin comillas en TF_VAR_*.
  type = string

  validation {
    # Solo host, sin esquema, puerto ni ruta: Django quita el puerto del Host antes de comparar, así
    # que una entrada con puerto no casaría nunca. Admite el comodín de subdominio (.ejemplo.com).
    condition     = alltrue([for h in split(",", var.allowed_hosts) : can(regex("^\\.?[A-Za-z0-9-]+(\\.[A-Za-z0-9-]+)*$", trimspace(h)))])
    error_message = "allowed_hosts es obligatoria: dominios separados por comas, sin esquema, puerto ni ruta."
  }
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

# --- Caché (ElastiCache con Valkey) ---

variable "redis_node_type" {
  description = "Tipo de nodo de ElastiCache. t4g es Graviton, el más barato."
  type        = string
  default     = "cache.t4g.micro"
}

variable "redis_multi_az" {
  description = "Réplica en otra zona con failover automático. Doble coste del nodo; desactivada por defecto (cara para un proyecto de clase). Ponla a true para activarla."
  type        = bool
  default     = false
}

# --- Ficheros (Cloudflare R2, API compatible con S3) ---
# El bucket no lo gestiona este Terraform: es de Cloudflare. Como las de Cognito, sin default y
# validadas: si faltan, falla el plan y no la tarea al arrancar. Van como TF_VAR_s3_* en make deploy.

variable "s3_endpoint_url" {
  description = "Endpoint de la API S3 de R2: https://<cuenta>.r2.cloudflarestorage.com (S3_ENDPOINT_URL)."
  type        = string

  validation {
    condition     = can(regex("^https://[A-Za-z0-9.-]+(:[0-9]+)?$", var.s3_endpoint_url))
    error_message = "s3_endpoint_url es obligatoria: https://<cuenta>.r2.cloudflarestorage.com, sin ruta ni barra final."
  }
}

variable "s3_bucket" {
  description = "Nombre del bucket de R2 (S3_BUCKET)."
  type        = string

  validation {
    condition     = can(regex("^[a-z0-9][a-z0-9-]{1,61}[a-z0-9]$", var.s3_bucket))
    error_message = "s3_bucket es obligatoria: el nombre del bucket de R2 (minúsculas, números y guiones)."
  }
}

variable "s3_public_url" {
  description = "URL pública de los objetos: el dominio público del bucket, con su ruta si la tiene (S3_PUBLIC_URL)."
  type        = string

  validation {
    condition     = can(regex("^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[^\\s?#*]*)?$", var.s3_public_url))
    error_message = "s3_public_url es obligatoria: https://<dominio>, con su ruta si la tiene."
  }
}

variable "s3_credentials_secret_arn" {
  description = "ARN completo del secreto con el token de R2: un JSON con access_key_id y secret_access_key."
  type        = string

  validation {
    # ARN completo, con el sufijo aleatorio: ECS lo necesita para leer un campo del JSON.
    condition     = can(regex("^arn:aws:secretsmanager:[a-z0-9-]+:[0-9]{12}:secret:.+-[A-Za-z0-9]{6}$", var.s3_credentials_secret_arn))
    error_message = "s3_credentials_secret_arn es obligatoria: el ARN completo del secreto, con su sufijo de 6 caracteres."
  }
}

# --- Front ---

variable "cors_allowed_origins" {
  description = "Orígenes de los front que pueden llamar a la API, separados por comas (CORS_ALLOWED_ORIGINS)."
  # Cadena y no lista: es el formato de la variable de Django y se escribe sin comillas en TF_VAR_*.
  type = string

  validation {
    # django-cors-headers rechaza un origen con ruta y no admite comodines: solo esquema, dominio y puerto.
    condition     = alltrue([for o in split(",", var.cors_allowed_origins) : can(regex("^https://[A-Za-z0-9.-]+(:[0-9]+)?$", trimspace(o)))])
    error_message = "cors_allowed_origins es obligatoria: orígenes https://<dominio> separados por comas, sin ruta ni barra final."
  }
}

variable "app_public_url" {
  description = "URL pública de la app: el enlace de los correos de invitación (APP_PUBLIC_URL)."
  type        = string

  validation {
    condition     = can(regex("^https://[A-Za-z0-9.-]+(:[0-9]+)?(/[^\\s?#*]*)?$", var.app_public_url))
    error_message = "app_public_url es obligatoria: https://<dominio de la app>."
  }
}
