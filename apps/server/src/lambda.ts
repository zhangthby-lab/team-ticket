// AWS 入口：没有端口。每来一个请求，Lambda 就调用一次 handler，
// 由适配器把 API Gateway 的事件转成 Request，再把 Response 转回去。
import { createHash, timingSafeEqual } from "node:crypto";
import { handle } from "@hono/aws-lambda";
import { Hono } from "hono";

import { app } from "./app";
// 打包时 ./env.server 会换成这个文件，所以两边拿到的是同一份配置
import { ENV } from "./env.lambda";

const sha256 = (value: string) => createHash("sha256").update(value).digest();
const expected = sha256(ENV.ORIGIN_VERIFY_SECRET);

const lambdaApp = new Hono();

// API Gateway 的地址是公开的。只接受 Cloudflare 转来的请求，防止有人绕过它直接访问。
// timingSafeEqual 的比较时间固定，不会让人根据快慢一位一位地猜出密钥；它要求长度相同，所以先算哈希。
lambdaApp.use(async (c, next) => {
  if (!timingSafeEqual(sha256(c.req.header("x-origin-verify") ?? ""), expected)) {
    return c.json({ error: "Forbidden" }, 403);
  }
  await next();
});
lambdaApp.route("/", app);

export const handler = handle(lambdaApp);
