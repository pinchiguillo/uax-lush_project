output "sns_topic_arn" {
  description = "Topic SNS de las alarmas."
  value       = aws_sns_topic.alarms.arn
}
