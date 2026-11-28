terraform {
  required_version = ">= 1.11.0" # 1.11+ para los argumentos write-only (contraseña fuera del estado)

  required_providers {
    aws = {
      source  = "hashicorp/aws"
      version = "~> 6.69"
    }
    random = {
      source  = "hashicorp/random"
      version = "~> 3.7"
    }
  }

  # Estado remoto en S3. El bucket y la región los pasa make (TF_STATE_BUCKET).
  backend "s3" {
    key          = "lush-prod/terraform.tfstate"
    use_lockfile = true
    encrypt      = true
  }
}
