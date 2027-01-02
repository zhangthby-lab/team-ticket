#!/usr/bin/env bash
# 发布前检查：用 CI 的角色，把发布时要用的查看类命令先跑一遍。只读，不改任何东西
# 查不了会改东西的命令（更新服务、登记任务定义、启动任务、上传代码），它们要靠 staging 完整发布一次来验证
# 脚本里新用到查看类命令时，也要加到这里
# 用法：check-permissions.sh。需要环境变量 CLUSTER、GO_SERVICE、NODE_FUNCTION
set -euo pipefail
FAILED=0

check() { # 名称 命令...
  local name="$1" output; shift
  if output=$("$@" 2>&1); then echo "✅ $name"
  else FAILED=1; echo "❌ $name"; echo "$output"; fi
}

check "登录 ECR" aws ecr get-authorization-token --query 'authorizationData[0].expiresAt'
for repo in team-ticket-go team-ticket-migrate; do
  check "查看镜像 $repo" aws ecr batch-get-image --repository-name "$repo" --image-ids imageTag=permission-check --query 'length(images)'
done

check "查看 Go 服务" aws ecs describe-services --cluster "$CLUSTER" --services "$GO_SERVICE" --query 'services[0].status'
check "查看任务定义" aws ecs describe-task-definition --task-definition "$GO_SERVICE" --query taskDefinition.revision
# 任务编号是假的：有权限会返回“找不到”，没权限才报错
check "查看迁移任务" aws ecs describe-tasks --cluster "$CLUSTER" --tasks 00000000000000000000000000000000 --query 'length(tasks)'

check "列出 Go 的发布" aws ecs list-service-deployments --cluster "$CLUSTER" --service "$GO_SERVICE" --max-results 1
# 查看进度要用真实的发布编号，拿最近一次的
DEPLOYMENT=$(aws ecs list-service-deployments --cluster "$CLUSTER" --service "$GO_SERVICE" --max-results 1 \
  --query 'serviceDeployments[0].serviceDeploymentArn' --output text 2>/dev/null || true)
if [[ "$DEPLOYMENT" == arn:* ]]; then
  check "查看 Go 的发布进度" aws ecs describe-service-deployments --service-deployment-arns "$DEPLOYMENT" --query 'serviceDeployments[0].status'
else
  FAILED=1; echo "❌ 查看 Go 的发布进度：没有拿到发布记录，无法检查"
fi

check "查看 Node 函数" aws lambda get-function-configuration --function-name "$NODE_FUNCTION" --query LastUpdateStatus

if [ "$FAILED" = 0 ]; then echo "查看类权限都正常"; fi
exit "$FAILED"
