# Caché de la API: ElastiCache con Valkey (el motor del compose) en las subredes privadas.
# Modo clúster desactivado: la caché de Django (RedisCache) no habla Redis Cluster, así que
# Serverless tampoco sirve. Solo entra por 6379 desde las tareas de la API.

resource "aws_security_group" "redis" {
  name        = "${local.name}-redis"
  description = "Valkey: solo desde las tareas de la API"
  vpc_id      = module.vpc.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "redis_from_backend" {
  security_group_id            = aws_security_group.redis.id
  referenced_security_group_id = aws_security_group.backend.id
  from_port                    = 6379
  to_port                      = 6379
  ip_protocol                  = "tcp"
}

resource "aws_elasticache_subnet_group" "redis" {
  name       = "${local.name}-redis"
  subnet_ids = module.vpc.private_subnets
}

resource "aws_elasticache_replication_group" "redis" {
  replication_group_id = "${local.name}-valkey"
  description          = "Cache de la API (Django RedisCache)"

  engine         = "valkey"
  engine_version = "8.0"
  node_type      = var.redis_node_type
  port           = 6379
  cluster_mode   = "disabled"

  # Con réplica, si cae el primario se promociona la otra zona. Sin ella, lo que usa la caché
  # (el panel) da error hasta que ElastiCache repone el nodo; las sesiones van en Postgres.
  num_cache_clusters         = var.redis_multi_az ? 2 : 1
  automatic_failover_enabled = var.redis_multi_az
  multi_az_enabled           = var.redis_multi_az

  subnet_group_name  = aws_elasticache_subnet_group.redis.name
  security_group_ids = [aws_security_group.redis.id]

  # TLS obligatorio para usar token: por eso REDIS_URL es rediss:// (ver secrets.tf).
  at_rest_encryption_enabled = true
  transit_encryption_enabled = true
  auth_token                 = random_password.redis_auth_token.result
  # Explícito: el proveedor 6.x ya no lo pone por defecto. No se llega a usar (ver lifecycle).
  auth_token_update_strategy = "ROTATE"

  # Caché pura, como el Valkey del compose: sin snapshots.
  snapshot_retention_limit   = 0
  auto_minor_version_upgrade = true
  # Después de la de RDS (sun:03:30-04:30), para no reiniciar las dos a la vez.
  maintenance_window = "sun:04:45-sun:05:45"

  # Un token nuevo recrea el clúster en vez de modificarlo: con ROTATE el viejo seguiría valiendo,
  # y SET solo se admite tras un ROTATE. Al ser solo caché no se pierde nada; el trigger de ecs.tf
  # redespliega las tareas con la REDIS_URL nueva y, mientras tanto, las lecturas de caché fallan
  # sin dar 500 (#63).
  lifecycle {
    replace_triggered_by = [random_password.redis_auth_token]
  }
}
