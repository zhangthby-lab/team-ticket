// Cloudflare 上的入口：接口请求转发给 API Gateway，其他请求交给 Next.js。
// 页面和接口用同一个域名，登录 Cookie 就不会被浏览器当成跨站的拦掉。
// @ts-ignore 这个文件在构建时才生成
import nextWorker from "./.open-next/worker.js";

type Env = {
  API_URL: string; // API Gateway 的调用 URL，结尾带 /staging
  ORIGIN_VERIFY_SECRET: string; // 证明请求来自这个 Worker，Lambda 会检查
};

function proxyToApi(request: Request, env: Env) {
  const { pathname, search } = new URL(request.url);
  const target = env.API_URL.replace(/\/$/, "") + pathname + search;
  const proxied = new Request(target, request);
  // 用 set 覆盖，用户自己带了同名的头也没用
  proxied.headers.set("x-origin-verify", env.ORIGIN_VERIFY_SECRET);
  return fetch(proxied, { redirect: "manual" });
}

export default {
  fetch(request: Request, env: Env, ctx: unknown): Promise<Response> {
    const { pathname } = new URL(request.url);
    if (pathname.startsWith("/api/") || pathname.startsWith("/trpc/")) {
      return proxyToApi(request, env);
    }
    return nextWorker.fetch(request, env, ctx);
  },
};
