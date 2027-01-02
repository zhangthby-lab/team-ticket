import { Duration } from "aws-cdk-lib";
import { Queue } from "aws-cdk-lib/aws-sqs";
import type { Construct } from "constructs";

// 主队列 + 死信队列，设置和网页上手动建的 staging 队列一样。
export function createEventQueue(scope: Construct, envName: string): Queue {
  // 处理失败的消息放这里，留 14 天方便查原因。
  const deadLetterQueue = new Queue(scope, "EventsDlq", {
    queueName: `team-ticket-${envName}-events-dlq`,
    retentionPeriod: Duration.days(14),
  });

  return new Queue(scope, "Events", {
    queueName: `team-ticket-${envName}-events`,
    // 要大于 Go 处理一批消息的最长时间（10 条 × 2 秒），否则没处理完就会被再发一次。
    visibilityTimeout: Duration.seconds(30),
    deadLetterQueue: { queue: deadLetterQueue, maxReceiveCount: 3 },
  });
}
