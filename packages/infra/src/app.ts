import { App, Tags } from "aws-cdk-lib";
import { envNameOf } from "./env-name.ts";
import { PreviewStack } from "./preview-stack.ts";
import { QueueStack } from "./queue-stack.ts";

const app = new App();
const context = (key: string): string | undefined => app.node.tryGetContext(key);
const region = "ap-southeast-2";

function createStack() {
  // 分支环境：cdk deploy -c branch=feat/login -c domain=example.com（平时用 preview.sh，不用自己输）
  const branch = context("branch");
  if (branch) {
    const domain = context("domain");
    if (!domain) throw new Error("缺少 -c domain=你的域名");
    const envName = envNameOf(branch);
    const stack = new PreviewStack(app, `team-ticket-preview-${envName}`, {
      envName,
      webUrl: `https://${envName}.${domain}`,
      // 要查询已有的 VPC，所以必须知道是哪个账户
      env: { account: process.env.CDK_DEFAULT_ACCOUNT, region },
    });
    return { stack, envName };
  }

  // 练习队列：cdk deploy -c env=practice
  const envName = context("env") ?? "practice";
  if (!/^[a-z][a-z0-9-]{0,19}$/.test(envName)) {
    throw new Error("env 只能用小写字母、数字和 -，以字母开头，最多 20 个字符");
  }
  // staging 的队列是在网页上建的，不归这份代码管。
  if (envName === "staging") throw new Error("staging 的队列已经在网页上建好了，请换一个环境名");
  const stack = new QueueStack(app, `team-ticket-${envName}-queue`, { envName, env: { region } });
  return { stack, envName };
}

const { stack, envName } = createStack();
Tags.of(stack).add("project", "team-ticket");
Tags.of(stack).add("env", envName);
