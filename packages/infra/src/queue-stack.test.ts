import { test } from "node:test";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { QueueStack } from "./queue-stack.ts";

test("主队列失败 3 次进死信队列", () => {
  const template = Template.fromStack(new QueueStack(new App(), "Test", { envName: "test" }));

  template.resourceCountIs("AWS::SQS::Queue", 2);
  template.hasResourceProperties("AWS::SQS::Queue", {
    QueueName: "team-ticket-test-events-dlq",
    MessageRetentionPeriod: 14 * 24 * 60 * 60,
  });
  template.hasResourceProperties("AWS::SQS::Queue", {
    QueueName: "team-ticket-test-events",
    VisibilityTimeout: 30,
    RedrivePolicy: {
      maxReceiveCount: 3,
      deadLetterTargetArn: { "Fn::GetAtt": [Match.stringLikeRegexp("^EventsDlq"), "Arn"] },
    },
  });
});
