#!/usr/bin/env bash
# 在 VPC 里启动一个一次性的 ECS 任务来执行迁移，失败就返回错误，后面的发布不会运行
# 用法：migrate.sh 镜像地址。需要环境变量 CLUSTER、GO_SERVICE、MIGRATE_FAMILY
set -euo pipefail
IMAGE="$1"

# 子网、安全组、数据库密钥都沿用 Go 服务的，不用再配一份
SERVICE=$(aws ecs describe-services --cluster "$CLUSTER" --services "$GO_SERVICE" --query 'services[0]' --output json)
GO_TASK=$(aws ecs describe-task-definition --task-definition "$(jq -r .taskDefinition <<<"$SERVICE")" --query taskDefinition --output json)

TASK_INPUT=$(jq --arg family "$MIGRATE_FAMILY" --arg image "$IMAGE" '{
  family: $family, requiresCompatibilities, networkMode, runtimePlatform, cpu, memory, executionRoleArn,
  containerDefinitions: [.containerDefinitions[] | select(.name == "go") | {
    name: "migrate", image: $image, essential: true,
    secrets: [.secrets[] | select(.name == "DATABASE_URL")],
    logConfiguration: (.logConfiguration | .options["awslogs-stream-prefix"] = "migrate")
  }]
}' <<<"$GO_TASK")
TASK_DEF=$(aws ecs register-task-definition --cli-input-json "$TASK_INPUT" --query taskDefinition.taskDefinitionArn --output text)

RUN=$(aws ecs run-task --cluster "$CLUSTER" --task-definition "$TASK_DEF" --launch-type FARGATE \
  --network-configuration "$(jq -c .networkConfiguration <<<"$SERVICE")" --output json)
TASK=$(jq -r '.tasks[0].taskArn // empty' <<<"$RUN")
if [ -z "$TASK" ]; then echo "迁移任务没有启动：$(jq -c .failures <<<"$RUN")"; exit 1; fi

echo "迁移任务已启动，等它结束"
aws ecs wait tasks-stopped --cluster "$CLUSTER" --tasks "$TASK"
RESULT=$(aws ecs describe-tasks --cluster "$CLUSTER" --tasks "$TASK" --query 'tasks[0].{code:containers[0].exitCode,reason:stoppedReason,detail:containers[0].reason}' --output json)
# 仓库是公开的，所以这里不打印迁移日志，到 CloudWatch 里看
if [ "$(jq -r .code <<<"$RESULT")" != "0" ]; then
  echo "迁移失败：$RESULT"
  echo "日志在 CloudWatch 里 Go 的日志组，流名称以 migrate/ 开头"
  exit 1
fi
echo "迁移完成"
