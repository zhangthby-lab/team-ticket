export type DatabaseConfig = {
  DATABASE_URL: string;
  // 连接池最多开几条连接，不填就是 pg 的默认值 10
  DATABASE_POOL_MAX?: number;
};
