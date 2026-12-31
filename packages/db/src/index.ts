import { drizzle } from "drizzle-orm/node-postgres";

import type { DatabaseConfig } from "./config";
import { relations } from "./relations";

export function createDb(env: DatabaseConfig) {
  const db = drizzle({
    connection: { connectionString: env.DATABASE_URL, max: env.DATABASE_POOL_MAX },
    relations,
  });
  // 空闲的连接被数据库断开时会触发 error。不监听的话，整个 Node 进程会退出
  db.$client.on("error", (error) => console.error("数据库空闲连接断开", error.message));
  return db;
}

export type Database = ReturnType<typeof createDb>;
