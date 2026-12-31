import { fileURLToPath } from "node:url";
import { defineConfig } from "tsdown";

const lambdaEnv = fileURLToPath(new URL("./src/env.lambda.ts", import.meta.url));

export default defineConfig([
  {
    entry: "./src/index.ts",
    format: "esm",
    outDir: "./dist",
    clean: true,
    deps: {
      alwaysBundle: (id) => id.startsWith("@team-ticket/"),
    },
  },
  {
    // Lambda 上没有 node_modules，所以把所有依赖都打进来
    entry: "./src/lambda.ts",
    format: "esm",
    platform: "node",
    outDir: "./dist-lambda",
    clean: true,
    deps: {
      alwaysBundle: /.*/,
    },
    plugins: [
      {
        name: "lambda-env",
        resolveId: (id: string) => (id === "./env.server" ? lambdaEnv : null),
      },
    ],
  },
]);
