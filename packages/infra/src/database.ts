import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client, type ClientConfig } from "pg";

// 每个分支在共用的 Aurora 集群里有自己的数据库和用户，用户名和库名相同。
// 只允许 preview_ 开头，防止误删 staging 的 team_ticket。
function check(name: string) {
  if (!/^preview_[a-z0-9_]{1,40}$/.test(name)) throw new Error(`不允许操作这个数据库: ${name}`);
}

async function withClient<T>(config: ClientConfig, run: (client: Client) => Promise<T>) {
  // Aurora 可能在休眠，醒来要十几秒
  const client = new Client({ ...config, connectionTimeoutMillis: 60_000 });
  await client.connect();
  try {
    return await run(client);
  } finally {
    await client.end();
  }
}

// 可以重复执行：已经有了就只更新密码。
export async function createDatabase(admin: ClientConfig, name: string, password: string) {
  check(name);
  await withClient(admin, async (client) => {
    const id = client.escapeIdentifier(name);
    const role = await client.query("SELECT 1 FROM pg_roles WHERE rolname = $1", [name]);
    const action = role.rowCount ? "ALTER" : "CREATE";
    await client.query(`${action} ROLE ${id} LOGIN PASSWORD ${client.escapeLiteral(password)}`);
    // 管理员要先成为这个用户的成员，才能建一个属于它的数据库
    await client.query(`GRANT ${id} TO CURRENT_USER WITH INHERIT TRUE, SET TRUE`);

    const database = await client.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
    if (!database.rowCount) await client.query(`CREATE DATABASE ${id} OWNER ${id}`);
    // 默认谁都能连，收回来，其他分支的用户就连不上
    await client.query(`REVOKE CONNECT ON DATABASE ${id} FROM PUBLIC`);
  });
}

export async function migrateDatabase(config: ClientConfig, migrationsFolder: string) {
  await withClient(config, (client) => migrate(drizzle({ client }), { migrationsFolder }));
}

export async function dropDatabase(admin: ClientConfig, name: string) {
  check(name);
  await withClient(admin, async (client) => {
    const id = client.escapeIdentifier(name);
    // FORCE：还有连接也断开，直接删
    await client.query(`DROP DATABASE IF EXISTS ${id} WITH (FORCE)`);
    await client.query(`DROP ROLE IF EXISTS ${id}`);
  });
}
