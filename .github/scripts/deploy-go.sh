#!/usr/bin/env bash
# 用新镜像更新 Go 服务，并确认跑起来的是新版本
# 用法：deploy-go.sh 镜像地址。需要环境变量 CLUSTER、GO_SERVICE
set -euo pipefail
IMAGE="$1"
CURRENT=$(aws ecs describe-services --cluster "$CLUSTER" --services "$GO_SERVICE" --query 'services[0].taskDefinition' --output text)

# 在现在的任务定义上只换镜像，其他配置不变。del 里的是 AWS 返回的只读字段，登记时不能带
TASK_INPUT=$(aws ecs describe-task-definition --task-definition "$CURRENT" --query taskDefinition --output json | jq --arg image "$IMAGE" '
  (.containerDefinitions[] | select(.name == "go") | .image) = $image
  | del(.taskDefinitionArn, .revision, .status, .requiresAttributes, .compatibilities, .registeredAt, .registeredBy, .deregisteredAt)')
NEW=$(aws ecs register-task-definition --cli-input-json "$TASK_INPUT" --query taskDefinition.taskDefinitionArn --output text)

aws ecs update-service --cluster "$CLUSTER" --service "$GO_SERVICE" --task-definition "$NEW" --query 'service.status' --output text
echo "等新容器通过健康检查、旧容器退出"
aws ecs wait services-stable --cluster "$CLUSTER" --services "$GO_SERVICE"

# 新版本起不来时，ECS 会自动退回旧版本，也算"稳定"，所以要再核对一次
RUNNING=$(aws ecs describe-services --cluster "$CLUSTER" --services "$GO_SERVICE" --query 'services[0].deployments[?status==`PRIMARY`].taskDefinition | [0]' --output text)
if [ "$RUNNING" != "$NEW" ]; then echo "新版本没有通过检查，ECS 已退回旧版本"; exit 1; fi
echo "Go 已更新：${NEW##*/}"
