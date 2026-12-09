provider "aws" {
  region = var.region

  default_tags {
    tags = {
      project     = "infra_almacenes"
      environment = "aws"
      managed_by  = "terraform"
    }
  }
}
