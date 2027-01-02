import { createHash } from "node:crypto";
import { pathToFileURL } from "node:url";

// 分支名转成环境名，用在域名、资源名里，所以只留小写字母、数字和 -。
// 结尾加 4 位哈希：feat/a-b 和 feat/a/b 转换后一样，没有哈希就会抢同一个环境。
export function envNameOf(branch: string): string {
  if (!branch || branch === "main") throw new Error("main 用 staging，不建分支环境");
  const slug = branch
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[^a-z]+/, "")
    .slice(0, 15)
    .replace(/-+$/, "");
  const hash = createHash("sha256").update(branch).digest("hex").slice(0, 4);
  return `${slug || "env"}-${hash}`;
}

// 给 preview.sh 用：node src/env-name.ts feat/login
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  console.log(envNameOf(process.argv[2] ?? ""));
}
