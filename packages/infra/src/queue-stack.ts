import { CfnOutput, Stack, type StackProps } from "aws-cdk-lib";
import type { Construct } from "constructs";
import { createEventQueue } from "./event-queue.ts";

type QueueStackProps = StackProps & { envName: string };

// Stack（堆栈）是一组一起创建、一起删除的 AWS 资源。这个只有队列，用来练习。
export class QueueStack extends Stack {
  constructor(scope: Construct, id: string, { envName, ...props }: QueueStackProps) {
    super(scope, id, props);
    const queue = createEventQueue(this, envName);
    // 部署完在终端显示地址，就是 Go 的 SQS_QUEUE_URL。
    new CfnOutput(this, "QueueUrl", { value: queue.queueUrl });
  }
}
