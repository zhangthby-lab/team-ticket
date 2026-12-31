// 本地入口：启动一个一直运行的 HTTP 服务
import { serve } from "@hono/node-server";

import { app } from "./app";

serve(
  {
    fetch: app.fetch,
    port: 3000,
  },
  (info) => {
    console.log(`Server is running on http://localhost:${info.port}`);
  },
);
