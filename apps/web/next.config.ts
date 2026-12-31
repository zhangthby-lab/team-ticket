import { varlockNextConfigPlugin } from "@varlock/nextjs-integration/plugin";

// Cloudflare 上没有 varlock 命令行，启动时读不了配置，所以 build:cloudflare 会把配置明文写进包里。
// 因此 .env.schema 里只能放公开的配置，密钥放 Cloudflare 的 Secret。
const withVarlock = varlockNextConfigPlugin({
  freezeIntoBundle: process.env._VARLOCK_ALLOW_PLAINTEXT_FROZEN_ENV === "1",
});
import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  typedRoutes: true,
  reactCompiler: true,
  // 只影响本地开发：那个悬浮图标会挡住用户菜单。报错时仍然会弹出来
  devIndicators: false,
};

export default withVarlock(nextConfig);
