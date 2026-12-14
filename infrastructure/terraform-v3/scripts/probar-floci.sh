#!/usr/bin/env bash
# Comprueba que la infraestructura desplegada en Floci funciona.
# Uso (desde infra_v3):  ./scripts/probar-floci.sh
set -uo pipefail
export AWS_ACCESS_KEY_ID=test AWS_SECRET_ACCESS_KEY=test AWS_DEFAULT_REGION=us-east-1
aws() { command aws --endpoint-url http://localhost:4566 "$@"; }

section() { printf '\n== %s\n' "$1"; }

section "VPC y subredes (esperado: 1 VPC 172.16.0.0/16, subredes public/private/data)"
aws ec2 describe-subnets --query 'Subnets[].[CidrBlock,Tags[?Key==`Name`]|[0].Value]' --output text

section "Internet gateway y NAT gateway"
aws ec2 describe-internet-gateways --query 'InternetGateways[].InternetGatewayId' --output text
aws ec2 describe-nat-gateways --query 'NatGateways[].[NatGatewayId,State]' --output text

section "Route tables (esperado: public, private, data)"
aws ec2 describe-route-tables --query 'RouteTables[].Tags[?Key==`Name`]|[].Value' --output text

section "NACL (esperado: private y data)"
aws ec2 describe-network-acls --query 'NetworkAcls[].Tags[?Key==`Name`]|[].Value' --output text

section "ECR (esperado: almacenes/app y almacenes/backup)"
aws ecr describe-repositories --query 'repositories[].repositoryName' --output text

section "ECS (tareas en marcha / deseadas; esperado: 2 2)"
aws ecs describe-services --cluster almacenes --services almacenes-app \
  --query 'services[0].[runningCount,desiredCount]' --output text

section "RDS (esperado: available)"
aws rds describe-db-instances --query 'DBInstances[0].[DBInstanceStatus,Endpoint.Address,Endpoint.Port]' --output text

section "ElastiCache (esperado: available)"
aws elasticache describe-replication-groups \
  --query 'ReplicationGroups[0].[Status,NodeGroups[0].PrimaryEndpoint.Address]' --output text

section "Cognito"
aws cognito-idp list-user-pools --max-results 5 --query 'UserPools[].Name' --output text

section "Secrets Manager"
aws secretsmanager list-secrets --query 'SecretList[].Name' --output text

section "Auto scaling (esperado: min 2, max 6)"
aws application-autoscaling describe-scalable-targets --service-namespace ecs \
  --query 'ScalableTargets[].[MinCapacity,MaxCapacity]' --output text

section "Copia semanal programada (esperado: ENABLED)"
aws scheduler get-schedule --name almacenes-backup-semanal --query '[ScheduleExpression,State]' --output text

section "Copias en Glacier"
aws s3 ls s3://almacenes-backups-000000000000/rds/ || echo "(todavía ninguna)"

section "Alarmas (esperado: OK)"
aws cloudwatch describe-alarms --query 'MetricAlarms[].[AlarmName,StateValue]' --output text

section "Últimos logs de la app"
aws logs tail /ecs/almacenes-app --since 10m | tail -n 10 || true
