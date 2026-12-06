# Provider apuntando a Floci (emulador de AWS en http://localhost:4566).
# Las credenciales son falsas: Floci no las valida.

locals {
  floci = "http://localhost:4566"
}

provider "aws" {
  region                      = "us-east-1"
  access_key                  = "test"
  secret_key                  = "test"
  skip_credentials_validation = true
  skip_metadata_api_check     = true
  skip_requesting_account_id  = true
  s3_use_path_style           = true

  default_tags {
    tags = {
      project     = "infra_almacenes"
      environment = "floci"
      managed_by  = "terraform"
    }
  }

  endpoints {
    applicationautoscaling = local.floci
    cloudwatch             = local.floci
    cognitoidp             = local.floci
    ec2                    = local.floci
    ecr                    = local.floci
    ecs                    = local.floci
    elasticache            = local.floci
    iam                    = local.floci
    kms                    = local.floci
    logs                   = local.floci
    rds                    = local.floci
    s3                     = local.floci
    scheduler              = local.floci
    secretsmanager         = local.floci
    sns                    = local.floci
    sts                    = local.floci
  }
}
