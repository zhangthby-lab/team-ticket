#!/usr/bin/env bash
# 管理分支环境。本地和 GitHub Actions 用的是同一个脚本
# 用法：preview.sh build|deploy|destroy|url 分支名
# 需要 PREVIEW_DOMAIN（例如 example.com）；deploy 和 destroy 还要登录 AWS 和 Cloudflare
set -euo pipefail
ACTION="${1:?缺少动作：build、deploy、destroy 或 url}"
BRANCH="${2:?缺少分支名}"
: "${PREVIEW_DOMAIN:?请先设置 PREVIEW_DOMAIN，例如 example.com}"
export AWS_REGION=ap-southeast-2 AWS_PAGER=""
if [ -z "${CI:-}" ]; then export AWS_PROFILE="${AWS_PROFILE:-admin-project}"; fi

cd "$(dirname "$0")"
ENV_NAME=$(node src/env-name.ts "$BRANCH")
STACK="team-ticket-preview-$ENV_NAME"
WORKER="team-ticket-preview-$ENV_NAME-web"
WEB_URL="https://$ENV_NAME.$PREVIEW_DOMAIN"
WEB=../../apps/web

case "$ACTION" in
  url) echo "$WEB_URL" ;;

  # 打包 Node 和前端，不需要任何密钥
  build)
    pnpm --filter server package:lambda
    NEXT_PUBLIC_SERVER_URL="$WEB_URL" pnpm --filter web build:cloudflare
    ;;

  deploy)
    # 先确认 Cloudflare 账号没登错：域名和 staging 的前端在同一个账号里。登错了网址不会生效
    (cd "$WEB" && pnpm exec wrangler deployments list --name team-ticket-staging-web >/dev/null) ||
      { echo "当前 Cloudflare 账号里找不到 team-ticket-staging-web，先用正确的账号运行 wrangler login"; exit 1; }

    pnpm exec cdk deploy "$STACK" -c branch="$BRANCH" -c domain="$PREVIEW_DOMAIN" --require-approval never

    # 前端要知道接口地址和来源密钥。写进临时文件，用完就删，不打印出来
    SECRETS=$(mktemp); trap 'rm -f "$SECRETS"' EXIT
    API_URL=$(aws cloudformation describe-stacks --stack-name "$STACK" \
      --query "Stacks[0].Outputs[?OutputKey=='ApiUrl'].OutputValue" --output text)
    aws secretsmanager get-secret-value --secret-id "team-ticket-preview/$ENV_NAME" --query SecretString --output text |
      jq --arg api "$API_URL" '{API_URL: $api, ORIGIN_VERIFY_SECRET}' >"$SECRETS"

    # 和 staging 用同一份配置，只换名字
    sed "s/team-ticket-staging-web/$WORKER/g" "$WEB/wrangler.jsonc" >"$WEB/wrangler.preview.jsonc"
    (cd "$WEB" && pnpm exec wrangler deploy --config wrangler.preview.jsonc \
      --domain "$ENV_NAME.$PREVIEW_DOMAIN" --secrets-file "$SECRETS")

    # 网址生效要一会儿，能打开才算成功
    # doh-url：直接问公共 DNS。用系统的 DNS，会一直记着"查不到"的旧结果
    for _ in {1..24}; do
      if curl -fsS -m 10 --doh-url https://1.1.1.1/dns-query -o /dev/null "$WEB_URL/login" 2>/dev/null; then echo "环境已就绪：$WEB_URL"; exit 0; fi
      sleep 5
    done
    echo "已发布，但 2 分钟内打不开 $WEB_URL，检查 Cloudflare 的 DNS 记录"
    exit 1
    ;;

  # 可以重复执行。两边都试着删，有一边失败就报错，不会悄悄留下收费的资源
  destroy)
    FAILED=0
    (cd "$WEB" && pnpm exec wrangler delete --name "$WORKER" --force) || { echo "前端没有删除成功，可能本来就不存在"; FAILED=1; }
    aws cloudformation delete-stack --stack-name "$STACK"
    echo "正在删除 AWS 资源，Lambda 的网卡释放较慢，可能要二三十分钟"
    aws cloudformation wait stack-delete-complete --stack-name "$STACK" || { echo "$STACK 没有删除成功，到 CloudFormation 查看"; FAILED=1; }
    exit "$FAILED"
    ;;

  *) echo "不认识的动作：$ACTION"; exit 1 ;;
esac
