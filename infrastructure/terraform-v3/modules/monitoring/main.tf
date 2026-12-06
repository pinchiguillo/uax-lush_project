resource "aws_sns_topic" "alarms" {
  name = "${var.name}-alarms"
}

resource "aws_sns_topic_subscription" "email" {
  count     = var.alarm_email == "" ? 0 : 1
  topic_arn = aws_sns_topic.alarms.arn
  protocol  = "email"
  endpoint  = var.alarm_email
}

locals {
  alarms = {
    app-cpu-alta = {
      namespace = "AWS/ECS", metric = "CPUUtilization", stat = "Average", threshold = 85, op = "GreaterThanThreshold"
      dims      = { ClusterName = var.cluster_name, ServiceName = var.app_service_name }
    }
    # Cada tarea es una réplica del túnel: menos tareas de las mínimas = menos conectores.
    app-pocas-tareas = {
      namespace = "ECS/ContainerInsights", metric = "RunningTaskCount", stat = "Minimum", threshold = var.min_tasks, op = "LessThanThreshold", missing = "breaching"
      dims      = { ClusterName = var.cluster_name, ServiceName = var.app_service_name }
    }
    rds-cpu-alta = {
      namespace = "AWS/RDS", metric = "CPUUtilization", stat = "Average", threshold = 80, op = "GreaterThanThreshold"
      dims      = { DBInstanceIdentifier = var.db_identifier }
    }
    rds-poco-espacio = {
      namespace = "AWS/RDS", metric = "FreeStorageSpace", stat = "Minimum", threshold = 2000000000, op = "LessThanThreshold"
      dims      = { DBInstanceIdentifier = var.db_identifier }
    }
    cache-memoria-alta = {
      namespace = "AWS/ElastiCache", metric = "DatabaseMemoryUsagePercentage", stat = "Average", threshold = 85, op = "GreaterThanThreshold"
      dims      = { ReplicationGroupId = var.cache_id }
    }
  }
}

resource "aws_cloudwatch_metric_alarm" "this" {
  for_each            = local.alarms
  alarm_name          = "${var.name}-${each.key}"
  namespace           = each.value.namespace
  metric_name         = each.value.metric
  statistic           = each.value.stat
  threshold           = each.value.threshold
  comparison_operator = each.value.op
  dimensions          = each.value.dims
  period              = 60
  evaluation_periods  = 5
  treat_missing_data  = lookup(each.value, "missing", "notBreaching") # sin datos = no alarma, salvo tareas
  alarm_actions       = [aws_sns_topic.alarms.arn]
  ok_actions          = [aws_sns_topic.alarms.arn]
}
