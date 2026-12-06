terraform {
  required_version = ">= 1.6"

  required_providers {
    aws    = { source = "hashicorp/aws", version = "~> 6.0" }
    random = { source = "hashicorp/random", version = "~> 3.6" }
  }

  # Estado remoto (recomendado en AWS real): crea antes el bucket y descomenta.
  # backend "s3" {
  #   bucket       = "TU-BUCKET-DE-ESTADO"
  #   key          = "infra_almacenes/terraform.tfstate"
  #   region       = "eu-west-1"
  #   encrypt      = true
  #   use_lockfile = true
  # }
}
