// AWS 入口：没有端口。每来一个请求，Lambda 就调用一次 handler，
// 由适配器把 API Gateway 的事件转成 Request，再把 Response 转回去。
import { handle } from "@hono/aws-lambda";

import { app } from "./app";

export const handler = handle(app);
