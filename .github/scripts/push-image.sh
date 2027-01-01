#!/usr/bin/env bash
# 打包镜像并推到 ECR，标签用 commit。最后一行输出镜像地址
# 用法：push-image.sh 仓库名 docker build 的参数...
set -euo pipefail
REPO="$1"; shift
REGISTRY=$(aws ecr get-authorization-token --query 'authorizationData[0].proxyEndpoint' --output text)
REGISTRY="${REGISTRY#https://}"
IMAGE="$REGISTRY/$REPO:$GITHUB_SHA"

# 标签不能覆盖。重跑同一个 commit 时镜像已经有了，直接用
FOUND=$(aws ecr batch-get-image --repository-name "$REPO" --image-ids "imageTag=$GITHUB_SHA" --query 'length(images)' --output text)
if [ "$FOUND" = "0" ]; then
  aws ecr get-login-password | docker login --username AWS --password-stdin "$REGISTRY" >&2
  docker build --provenance=false -t "$IMAGE" "$@" >&2
  docker push "$IMAGE" >&2
fi
echo "$IMAGE"
