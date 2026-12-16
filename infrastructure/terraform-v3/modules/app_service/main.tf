# Servicio ECS Fargate: cada tarea lleva DOS contenedores.
#   app          -> el dashboard (Django), escucha en localhost:<port>
#   cloudflared  -> conector del túnel; en Cloudflare el hostname apunta a http://localhost:<port>
# Todas las tareas usan el MISMO token, así que cada tarea es una réplica del túnel y
# Cloudflare reparte las peticiones entre las réplicas conectadas (ese es el balanceo).
# Si una tarea cae, su conector desaparece y Cloudflare deja de enviarle tráfico.

data "aws_region" "current" {}

resource "aws_cloudwatch_log_group" "this" {
  name              = "/ecs/${var.name}"
  retention_in_days = var.log_retention_days
}

locals {
  logs = {
    logDriver = "awslogs"
    options = {
      awslogs-group         = aws_cloudwatch_log_group.this.name
      awslogs-region        = data.aws_region.current.region
      awslogs-stream-prefix = "ecs"
    }
  }
}

resource "aws_ecs_task_definition" "this" {
  family                   = var.name
  requires_compatibilities = ["FARGATE"]
  network_mode             = "awsvpc"
  cpu                      = var.cpu
  memory                   = var.memory
  execution_role_arn       = var.execution_role_arn
  task_role_arn            = var.task_role_arn

  runtime_platform {
    operating_system_family = "LINUX"
    cpu_architecture        = "X86_64"
  }

  container_definitions = jsonencode(concat(
    [{
      name             = "app"
      image            = var.image
      essential        = true
      portMappings     = [{ containerPort = var.port, protocol = "tcp" }]
      environment      = [for k, v in var.environment : { name = k, value = v }]
      secrets          = [for k, v in var.secrets : { name = k, valueFrom = v }]
      logConfiguration = local.logs
    }],
    var.enable_tunnel ? [{
      name      = "cloudflared"
      image     = var.cloudflared_image
      essential = true # si el túnel cae, ECS reemplaza la tarea entera
      command = [
        "tunnel", "--no-autoupdate", "--edge-ip-version", "auto",
        "--metrics", "0.0.0.0:2000", "run",
      ]
      secrets          = [{ name = "TUNNEL_TOKEN", valueFrom = var.tunnel_token_arn }]
      dependsOn        = [{ containerName = "app", condition = "START" }]
      logConfiguration = local.logs
    }] : [],
  ))
}

resource "aws_ecs_service" "this" {
  name                   = var.name
  cluster                = var.cluster_arn
  task_definition        = aws_ecs_task_definition.this.arn
  desired_count          = var.min_count
  launch_type            = "FARGATE"
  enable_execute_command = true
  propagate_tags         = "SERVICE"

  network_configuration {
    subnets          = var.subnet_ids
    security_groups  = [var.sg_id]
    assign_public_ip = false
  }

  deployment_minimum_healthy_percent = 100
  deployment_maximum_percent         = 200

  deployment_circuit_breaker {
    enable   = true
    rollback = true
  }

  lifecycle {
    ignore_changes = [desired_count] # lo gestiona el autoescalado
  }
}

# ---- Auto scaling por CPU
resource "aws_appautoscaling_target" "this" {
  service_namespace  = "ecs"
  scalable_dimension = "ecs:service:DesiredCount"
  resource_id        = "service/${element(split("/", var.cluster_arn), 1)}/${aws_ecs_service.this.name}"
  min_capacity       = var.min_count
  max_capacity       = var.max_count
}

resource "aws_appautoscaling_policy" "cpu" {
  name               = "${var.name}-cpu"
  policy_type        = "TargetTrackingScaling"
  service_namespace  = aws_appautoscaling_target.this.service_namespace
  resource_id        = aws_appautoscaling_target.this.resource_id
  scalable_dimension = aws_appautoscaling_target.this.scalable_dimension

  target_tracking_scaling_policy_configuration {
    target_value       = var.cpu_target
    scale_in_cooldown  = 300
    scale_out_cooldown = 60

    predefined_metric_specification {
      predefined_metric_type = "ECSServiceAverageCPUUtilization"
    }
  }
}
