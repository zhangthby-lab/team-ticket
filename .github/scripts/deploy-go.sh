#!/usr/bin/env bash
# 用新镜像更新 Go 服务，等发布结束，并确认没有回滚。滚动更新和灰度（CANARY）都能用
# 用法：deploy-go.sh 镜像地址。需要环境变量 CLUSTER、GO_SERVICE
set -euo pipefail
IMAGE="$1"
POLL_SECONDS="${POLL_SECONDS:-15}"

CURRENT=$(aws ecs describe-services --cluster "$CLUSTER" --services "$GO_SERVICE" --query 'services[0].taskDefinition' --output text)

# 在现在的任务定义上只换镜像，其他配置不变。del 里的是 AWS 返回的只读字段，登记时不能带
TASK_INPUT=$(aws ecs describe-task-definition --task-definition "$CURRENT" --query taskDefinition --output json | jq --arg image "$IMAGE" '
  (.containerDefinitions[] | select(.name == "go") | .image) = $image
  | del(.taskDefinitionArn, .revision, .status, .requiresAttributes, .compatibilities, .registeredAt, .registeredBy, .deregisteredAt)')
NEW=$(aws ecs register-task-definition --cli-input-json "$TASK_INPUT" --query taskDefinition.taskDefinitionArn --output text)

# 正在进行的发布
active_deployments() {
  aws ecs list-service-deployments --cluster "$CLUSTER" --service "$GO_SERVICE" --status PENDING IN_PROGRESS \
    --query 'serviceDeployments[].serviceDeploymentArn' --output json
}

# 有人在网页上发布时先停下，否则会把别人的发布打断
if [ "$(active_deployments | jq length)" != 0 ]; then echo "已经有一个发布在进行，等它结束再重新运行"; exit 1; fi
aws ecs update-service --cluster "$CLUSTER" --service "$GO_SERVICE" --task-definition "$NEW" --query 'service.status' --output text

# 找到刚刚开始的这次发布，后面只看它的结果
DEPLOYMENT=""
for _ in {1..12}; do
  DEPLOYMENT=$(active_deployments | jq -r '.[0] // empty')
  if [ -n "$DEPLOYMENT" ]; then break; fi
  sleep "$POLL_SECONDS"
done
if [ -z "$DEPLOYMENT" ]; then echo "没有找到这次发布，到 ECS 服务的部署页面查看"; exit 1; fi

# 灰度要等观察时间，所以比滚动更新久。最多等约 30 分钟
LAST=""
for _ in {1..120}; do
  STATE=$(aws ecs describe-service-deployments --service-deployment-arns "$DEPLOYMENT" --query 'serviceDeployments[0]' --output json)
  STATUS=$(jq -r .status <<<"$STATE")
  NOW="$STATUS $(jq -r '.lifecycleStage // ""' <<<"$STATE")"
  if [ "$NOW" != "$LAST" ]; then echo "$(date -u +%T) $NOW"; LAST="$NOW"; fi
  case "$STATUS" in
    SUCCESSFUL) echo "Go 已更新：${NEW##*/}"; exit 0 ;;
    STOPPED | ROLLBACK_SUCCESSFUL | ROLLBACK_FAILED)
      echo "新版本没有发布成功（$STATUS），原因到 ECS 服务的部署页面查看"
      exit 1 ;;
  esac
  sleep "$POLL_SECONDS"
done
echo "等太久了，发布可能还在进行，到 ECS 服务的部署页面查看"
exit 1
