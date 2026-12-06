# Servicio ECS Fargate para la API. Tareas en ARM64 (Graviton, más barato), sin
# IP pública, con el sistema de ficheros de la raíz de solo lectura y escalado
# por CPU. Las tareas solo reciben tráfico del ALB.

resource "aws_security_group" "backend" {
  name        = "${local.name}-backend"
  description = "Tareas de la API: solo desde el ALB"
  vpc_id      = module.vpc.vpc_id
}

resource "aws_vpc_security_group_ingress_rule" "backend_from_alb" {
  security_group_id            = aws_security_group.backend.id
  referenced_security_group_id = aws_security_group.alb.id
  from_port                    = 8000
  to_port                      = 8000
  ip_protocol                  = "tcp"
}

resource "aws_vpc_security_group_egress_rule" "backend_all" {
  security_group_id = aws_security_group.backend.id
  cidr_ipv4         = "0.0.0.0/0"
  ip_protocol       = "-1"
}

resource "aws_cloudwatch_log_group" "backend" {
  name              = "/ecs/${local.name}-backend"
  retention_in_days = 30
}

resource "aws_ecs_cluster" "main" {
  name = local.name
}

data "aws_iam_policy_document" "ecs_tasks_assume" {
  statement {
    actions = ["sts:AssumeRole"]
    principals {
      type        = "Service"
      identifiers = ["ecs-tasks.amazonaws.com"]
    }
    # Solo tareas de esta cuenta (confused deputy): el rol de la tarea puede deshabilitar cuentas.
    condition {
      test     = "StringEquals"
      variable = "aws:SourceAccount"
      values   = [data.aws_caller_identity.current.account_id]
    }
  }
}

resource "aws_iam_role" "task_execution" {
  name               = "${local.name}-backend-execution"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
}

resource "aws_iam_role_policy_attachment" "task_execution_base" {
  role       = aws_iam_role.task_execution.name
  policy_arn = "arn:aws:iam::aws:policy/service-role/AmazonECSTaskExecutionRolePolicy"
}

# Solo puede leer los secretos que inyecta en el contenedor. El de R2 va con la clave por
# defecto de Secrets Manager (lo comprueba secrets.tf), así que no hace falta kms:Decrypt.
data "aws_iam_policy_document" "task_execution_secrets" {
  statement {
    actions = ["secretsmanager:GetSecretValue"]
    resources = [
      aws_secretsmanager_secret.django_secret_key.arn,
      aws_secretsmanager_secret.postgres_password.arn,
      aws_secretsmanager_secret.redis_url.arn,
      data.aws_secretsmanager_secret.r2_credentials.arn,
    ]
  }
}

resource "aws_iam_role_policy" "task_execution_secrets" {
  name   = "read-backend-secrets"
  role   = aws_iam_role.task_execution.id
  policy = data.aws_iam_policy_document.task_execution_secrets.json
}

# Rol de la propia API (no el de arranque): las acciones del backoffice sobre las cuentas de
# Cognito (bloquear, cerrar sesiones, MFA, contraseña), solo sobre el pool de la app.
data "aws_caller_identity" "current" {}

locals {
  # cognito_issuer = https://cognito-idp.<región>.amazonaws.com/<pool> (validado en variables.tf).
  cognito_pool     = regex("^https://cognito-idp\\.([a-z0-9-]+)\\.amazonaws\\.com/([a-z0-9-]+_[A-Za-z0-9]+)$", var.cognito_issuer)
  cognito_pool_arn = "arn:aws:cognito-idp:${local.cognito_pool[0]}:${data.aws_caller_identity.current.account_id}:userpool/${local.cognito_pool[1]}"
}

resource "aws_iam_role" "task" {
  name               = "${local.name}-backend-task"
  assume_role_policy = data.aws_iam_policy_document.ecs_tasks_assume.json
}

data "aws_iam_policy_document" "task_cognito_admin" {
  statement {
    actions = [
      "cognito-idp:AdminGetUser",
      "cognito-idp:AdminDisableUser",
      "cognito-idp:AdminEnableUser",
      "cognito-idp:AdminUserGlobalSignOut",
      "cognito-idp:AdminSetUserMFAPreference",
      "cognito-idp:AdminResetUserPassword",
    ]
    resources = [local.cognito_pool_arn]
  }
}

resource "aws_iam_role_policy" "task_cognito_admin" {
  name   = "cognito-admin-backoffice"
  role   = aws_iam_role.task.id
  policy = data.aws_iam_policy_document.task_cognito_admin.json
}

resource "aws_ecs_task_definition" "backend" {
  family                   = "${local.name}-backend"
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.task_cpu
  memory                   = var.task_memory
  execution_role_arn       = aws_iam_role.task_execution.arn
  task_role_arn            = aws_iam_role.task.arn

  runtime_platform {
    cpu_architecture        = var.cpu_architecture
    operating_system_family = "LINUX"
  }

  # gunicorn escribe en /tmp (heartbeat de los workers); el resto, de solo lectura.
  volume {
    name = "tmp"
  }

  container_definitions = jsonencode([{
    name      = "backend"
    image     = "${var.image_registry}/lush-backend:${var.image_tag}"
    essential = true

    # Solo escucha en local: el tráfico entra por el contenedor "proxy" (puerto 8000).
    readonlyRootFilesystem = true
    mountPoints            = [{ sourceVolume = "tmp", containerPath = "/tmp", readOnly = false }]

    environment = [
      { name = "DJANGO_DEBUG", value = "0" },
      # gunicorn solo en local; nginx (contenedor "proxy") escucha en el 8000 que ve el ALB.
      { name = "GUNICORN_BIND", value = "127.0.0.1:8001" },
      # 127.0.0.1 hace falta para el healthcheck de la imagen; el dominio público llega en allowed_hosts (obligatoria).
      { name = "DJANGO_ALLOWED_HOSTS", value = "127.0.0.1,${aws_lb.main.dns_name},${var.allowed_hosts}" },
      { name = "POSTGRES_HOST", value = aws_db_instance.postgres.address },
      { name = "POSTGRES_PORT", value = tostring(aws_db_instance.postgres.port) },
      { name = "POSTGRES_DB", value = var.db_name },
      { name = "POSTGRES_USER", value = var.db_username },
      # RDS fuerza TLS (rds.force_ssl=1); 'require' hace que el cliente también lo exija.
      { name = "POSTGRES_SSLMODE", value = "require" },
      # Cognito (Bearer). Obligatorias y validadas en el plan: ver variables.tf.
      { name = "COGNITO_ISSUER", value = var.cognito_issuer },
      { name = "COGNITO_APP_CLIENT_ID", value = var.cognito_app_client_id },
      { name = "COGNITO_JWKS_URL", value = var.cognito_jwks_url },
      # /version devuelve la release desplegada (VERSION, vía make deploy).
      { name = "APP_VERSION", value = var.image_tag },
      # Los front que pueden llamar a la API y el enlace de los correos de invitación.
      { name = "CORS_ALLOWED_ORIGINS", value = var.cors_allowed_origins },
      { name = "APP_PUBLIC_URL", value = var.app_public_url },
      # Ficheros en Cloudflare R2 por su API S3. R2 exige la región "auto".
      { name = "S3_ENDPOINT_URL", value = var.s3_endpoint_url },
      { name = "S3_PUBLIC_URL", value = var.s3_public_url },
      { name = "S3_BUCKET", value = var.s3_bucket },
      { name = "S3_REGION", value = "auto" },
    ]

    secrets = [
      { name = "DJANGO_SECRET_KEY", valueFrom = aws_secretsmanager_secret.django_secret_key.arn },
      # Secreto con la contraseña en texto plano (secrets.tf), no un JSON.
      { name = "POSTGRES_PASSWORD", valueFrom = aws_secretsmanager_secret.postgres_password.arn },
      # rediss:// con el token de Valkey (secrets.tf).
      { name = "REDIS_URL", valueFrom = aws_secretsmanager_secret.redis_url.arn },
      # Token de R2: campos del JSON del secreto que se crea antes del primer despliegue.
      { name = "S3_ACCESS_KEY_ID", valueFrom = "${data.aws_secretsmanager_secret.r2_credentials.arn}:access_key_id::" },
      { name = "S3_SECRET_ACCESS_KEY", valueFrom = "${data.aws_secretsmanager_secret.r2_credentials.arn}:secret_access_key::" },
    ]

    logConfiguration = {
      logDriver = "awslogs"
      options = {
        awslogs-group         = aws_cloudwatch_log_group.backend.name
        awslogs-region        = var.region
        awslogs-stream-prefix = "backend"
      }
    }
    },
    # Proxy delante de gunicorn (F11): lee la petición entera antes de pasarla, así un cliente
    # lento no retiene hilos de la API. La configuración es infrastructure/nginx/prod.conf y entra
    # por entorno porque no hay imagen propia ni disco de escritura salvo /tmp.
    {
      name      = "proxy"
      image     = "nginxinc/nginx-unprivileged:1.28-alpine"
      essential = true

      portMappings = [{ containerPort = 8000, protocol = "tcp" }]

      readonlyRootFilesystem = true
      mountPoints            = [{ sourceVolume = "tmp", containerPath = "/tmp", readOnly = false }]

      # Arranca con la tarea; mientras gunicorn aplica migraciones, responde 502 y el ALB espera
      # (health_check_grace_period_seconds del servicio).
      dependsOn = [{ containerName = "backend", condition = "START" }]

      environment = [{ name = "NGINX_CONF", value = file("${path.module}/../nginx/prod.conf") }]
      command     = ["sh", "-c", "printf '%s' \"$NGINX_CONF\" > /tmp/nginx.conf && exec nginx -c /tmp/nginx.conf -g 'daemon off;'"]

      logConfiguration = {
        logDriver = "awslogs"
        options = {
          awslogs-group         = aws_cloudwatch_log_group.backend.name
          awslogs-region        = var.region
          awslogs-stream-prefix = "proxy"
        }
      }
  }])
}

resource "aws_ecs_service" "backend" {
  name            = "backend"
  cluster         = aws_ecs_cluster.main.id
  task_definition = aws_ecs_task_definition.backend.arn
  desired_count   = var.desired_count
  launch_type     = "FARGATE"

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200
  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  network_configuration {
    subnets          = module.vpc.private_subnets
    security_groups  = [aws_security_group.backend.id]
    assign_public_ip = false
  }

  load_balancer {
    target_group_arn = aws_lb_target_group.backend.arn
    container_name   = "proxy"
    container_port   = 8000
  }

  health_check_grace_period_seconds = 60

  # Espera a que el servicio se estabilice: si las tareas no arrancan, el apply falla
  # (y el circuit breaker vuelve a la revisión anterior) en vez de dar éxito a ciegas.
  wait_for_steady_state = true

  # Las tareas leen la contraseña de Postgres y REDIS_URL al arrancar y la task definition solo
  # lleva sus ARN: si cambia el valor de alguno (rotar la contraseña, o token o endpoint nuevos),
  # esto fuerza un despliegue para que los vuelvan a leer.
  force_new_deployment = true
  triggers = {
    postgres_password = aws_secretsmanager_secret_version.postgres_password.version_id
    redis_url         = aws_secretsmanager_secret_version.redis_url.version_id
  }

  # El número de tareas lo manda el autoescalado, no Terraform.
  lifecycle {
    ignore_changes = [desired_count]
  }

  # Sin estas dependencias, el servicio puede crearse antes de que exista el listener
  # HTTPS (con certificado), de que el rol pueda leer los secretos o de que la API tenga
  # permiso sobre Cognito (sin él, las acciones del backoffice darían 503 al estrenar el rol).
  # La task definition solo apunta al ARN de cada secreto, no a su valor: sin las versiones,
  # las tareas arrancarían sin poder leer la contraseña de Postgres, o sin REDIS_URL mientras
  # ElastiCache se crea (tarda minutos), y el circuit breaker revertiría el despliegue.
  depends_on = [
    aws_lb_listener.http,
    aws_lb_listener.https,
    aws_iam_role_policy_attachment.task_execution_base,
    aws_iam_role_policy.task_execution_secrets,
    aws_iam_role_policy.task_cognito_admin,
    aws_secretsmanager_secret_version.postgres_password,
    aws_secretsmanager_secret_version.django_secret_key,
    aws_secretsmanager_secret_version.redis_url,
  ]
}

resource "aws_appautoscaling_target" "backend" {
  service_namespace  = "ecs"
  scalable_dimension = "ecs:service:DesiredCount"
  resource_id        = "service/${aws_ecs_cluster.main.name}/${aws_ecs_service.backend.name}"
  min_capacity       = var.min_capacity
  max_capacity       = var.max_capacity
}

resource "aws_appautoscaling_policy" "backend_cpu" {
  name               = "${local.name}-backend-cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.backend.service_namespace
  scalable_dimension = aws_appautoscaling_target.backend.scalable_dimension
  resource_id        = aws_appautoscaling_target.backend.resource_id

  target_tracking_scaling_policy_configuration {
    target_value       = 60
    scale_in_cooldown  = 300
    scale_out_cooldown = 60

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}
