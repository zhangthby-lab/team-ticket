// 在 VPC 里运行的 Lambda。创建环境时建库、迁移，删除环境时删库，由 CloudFormation 调用。
import { randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import {
  GetSecretValueCommand,
  PutSecretValueCommand,
  SecretsManagerClient,
} from "@aws-sdk/client-secrets-manager";
import type { ClientConfig } from "pg";
import { createDatabase, dropDatabase, migrateDatabase } from "./database.ts";

type Event = { RequestType: "Create" | "Update" | "Delete"; PhysicalResourceId?: string };

const { ADMIN_SECRET_ID = "", APP_SECRET_ID = "", DATABASE_NAME = "" } = process.env;
const secrets = new SecretsManagerClient();

async function readSecret(id: string): Promise<Record<string, string>> {
  const { SecretString } = await secrets.send(new GetSecretValueCommand({ SecretId: id }));
  return JSON.parse(SecretString ?? "{}");
}

const newSecret = () => randomBytes(32).toString("hex");

export async function handler(event: Event) {
  const adminUrl = new URL((await readSecret(ADMIN_SECRET_ID)).DATABASE_URL ?? "");
  const server: ClientConfig = {
    host: adminUrl.hostname,
    port: Number(adminUrl.port || 5432),
    ssl: { ca: readFileSync(new URL("./rds.pem", import.meta.url), "utf8") },
  };
  const admin: ClientConfig = {
    ...server,
    user: decodeURIComponent(adminUrl.username),
    password: decodeURIComponent(adminUrl.password),
    database: "postgres",
  };

  if (event.RequestType === "Delete") {
    await dropDatabase(admin, DATABASE_NAME);
    return { PhysicalResourceId: event.PhysicalResourceId };
  }

  // 更新时沿用原来的值，不然正在运行的 Go 和 Node 会连不上
  const old = await readSecret(APP_SECRET_ID);
  const password = old.DATABASE_PASSWORD ?? newSecret();
  const url = (cert: string) =>
    `postgresql://${DATABASE_NAME}:${password}@${adminUrl.host}/${DATABASE_NAME}?sslmode=verify-full&sslrootcert=${cert}`;
  const values = {
    DATABASE_PASSWORD: password,
    DATABASE_URL: url("/var/task/rds.pem"), // Node，证书在 Lambda 的代码包里
    GO_DATABASE_URL: url("/certs/rds.pem"), // Go，证书在镜像里
    BETTER_AUTH_SECRET: old.BETTER_AUTH_SECRET ?? newSecret(),
    INTERNAL_JWT_SECRET: old.INTERNAL_JWT_SECRET ?? newSecret(),
    ORIGIN_VERIFY_SECRET: old.ORIGIN_VERIFY_SECRET ?? newSecret(),
  };
  await secrets.send(
    new PutSecretValueCommand({ SecretId: APP_SECRET_ID, SecretString: JSON.stringify(values) }),
  );

  await createDatabase(admin, DATABASE_NAME, password);
  const app = { ...server, user: DATABASE_NAME, password, database: DATABASE_NAME };
  await migrateDatabase(app, new URL("./migrations", import.meta.url).pathname);
  return { PhysicalResourceId: DATABASE_NAME };
}
