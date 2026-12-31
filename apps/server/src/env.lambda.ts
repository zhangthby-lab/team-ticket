// Lambda 版的 env.server.ts，打包时由 tsdown.config.ts 替换进来。
// 本地用的 varlock 启动时要调用命令行工具，Lambda 里没有，所以自己读取并校验。
// 字段要和 .env.schema 保持一致。
import { GetSecretValueCommand, SecretsManagerClient } from "@aws-sdk/client-secrets-manager";
import { z } from "zod";

// 密码和密钥从 Secrets Manager 读，不放在 Lambda 的环境变量里（那里在网页上能直接看到）。
// 这段代码只在 Lambda 冷启动时运行一次，之后的请求直接复用。
const { SecretString } = await new SecretsManagerClient().send(
  new GetSecretValueCommand({ SecretId: process.env.SECRET_ID }),
);

const parsed = z
  .object({
    BETTER_AUTH_SECRET: z.string().min(32),
    BETTER_AUTH_URL: z.url(),
    CORS_ORIGIN: z.url(),
    DATABASE_URL: z.string().min(1),
    GO_SERVICE_URL: z.url(),
    INTERNAL_JWT_SECRET: z.string().min(32),
    ORIGIN_VERIFY_SECRET: z.string().min(32), // 只有 Lambda 用，所以 .env.schema 里没有
  })
  .parse({ ...process.env, ...JSON.parse(SecretString ?? "{}") });

// 一个 Lambda 实例同一时间只处理一个请求，用不了 10 条连接。
// 开多了，Lambda 一扩容就会占满数据库的连接数。
export const ENV = { ...parsed, DATABASE_POOL_MAX: 2 };
