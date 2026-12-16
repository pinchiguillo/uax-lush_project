variable "name" {
  type        = string
  description = "Nombre del cluster y prefijo de los roles."
}

variable "secret_arns" {
  type        = list(string)
  description = "Secretos que el rol de ejecución puede leer."
}

variable "kms_key_arn" {
  type        = string
  description = "Clave KMS con la que se descifran los secretos."
}
