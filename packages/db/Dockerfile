# 只用来执行数据库迁移，跑完就退出。在仓库根目录打包：
# docker build -f packages/db/Dockerfile .
FROM node:24-slim
ENV NODE_ENV=production CI=true
WORKDIR /app
# Aurora 的根证书，路径要和 DATABASE_URL 里的 sslrootcert 一致
ADD --chmod=755 https://truststore.pki.rds.amazonaws.com/global/global-bundle.pem /certs/rds.pem
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/config packages/config
COPY packages/db packages/db
# 环境变量的规则写在 server 里，db 会引用它
COPY apps/server/.env.schema apps/server/.env.schema
# drizzle-kit 在 devDependencies 里，所以要加 --prod=false
# ignore-scripts：安装后的脚本是给所有应用生成类型的，这里用不到
RUN corepack enable && pnpm install --frozen-lockfile --prod=false --ignore-scripts --filter @team-ticket/db... \
  && rm -rf /root/.cache /root/.local/share/pnpm
USER node
WORKDIR /app/packages/db
CMD ["node_modules/.bin/drizzle-kit", "migrate"]
