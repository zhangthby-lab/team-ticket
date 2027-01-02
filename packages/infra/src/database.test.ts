import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { Client } from "pg";
import { createDatabase, dropDatabase, migrateDatabase } from "./database.ts";

test("拒绝删除不是 preview_ 开头的库", async () => {
  await assert.rejects(dropDatabase({}, "team_ticket"), /不允许/);
  await assert.rejects(createDatabase({}, "postgres", "x"), /不允许/);
});

// 要连真的 PostgreSQL，没有设置 TEST_DATABASE_URL 就跳过。用户要有 CREATEDB、CREATEROLE 权限
const url = process.env.TEST_DATABASE_URL;
test("建库、迁移、隔离、删库，都能重复执行", { skip: !url }, async () => {
  const admin = { connectionString: url };
  const { host, port } = new Client(admin);
  const config = (name: string, password: string) => ({ host, port, user: name, password, database: name });
  const migrations = fileURLToPath(new URL("../../db/src/migrations", import.meta.url));
  const [a, b] = ["preview_test_a", "preview_test_b"];
  try {
    for (const password of ["old", "new"]) {
      await createDatabase(admin, a, password);
      await migrateDatabase(config(a, password), migrations);
    }
    await createDatabase(admin, b, "b");

    const client = new Client(config(a, "new"));
    await client.connect();
    const { rows } = await client.query("SELECT to_regclass('ticket') AS t, to_regclass('outbox') AS o");
    await client.end();
    assert.deepEqual(rows, [{ t: "ticket", o: "outbox" }]);

    const other = new Client({ ...config(b, "b"), database: a });
    await assert.rejects(other.connect(), /permission denied/);
  } finally {
    for (const name of [a, b, a]) await dropDatabase(admin, name);
  }
});
