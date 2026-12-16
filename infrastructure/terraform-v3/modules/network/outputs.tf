output "vpc_id" {
  description = "ID de la VPC."
  value       = aws_vpc.this.id
}

output "vpc_cidr" {
  description = "CIDR de la VPC."
  value       = aws_vpc.this.cidr_block
}

output "public_subnet_id" {
  description = "Subred pública (solo contiene el NAT)."
  value       = aws_subnet.public.id
}

output "private_subnet_id" {
  description = "Subred privada de las tareas ECS."
  value       = aws_subnet.private.id
}

output "data_subnet_ids" {
  description = "Subredes de datos (RDS + ElastiCache)."
  value       = aws_subnet.data[*].id
}

output "nat_public_ip" {
  description = "IP pública de salida de las tareas."
  value       = aws_eip.nat.public_ip
}
