import assert from "node:assert/strict";
import { test } from "node:test";
import { App } from "aws-cdk-lib";
import { Match, Template } from "aws-cdk-lib/assertions";
import { Code } from "aws-cdk-lib/aws-lambda";
import { PreviewStack } from "./preview-stack.ts";

// 只生成模板，不访问 AWS，也不真的打包
const app = new App({ context: { "aws:cdk:bundling-stacks": [] } });
const template = Template.fromStack(
  new PreviewStack(app, "Test", {
    envName: "feat-login-1234",
    webUrl: "https://feat-login-1234.example.com",
    nodeCode: Code.fromInline("exports.handler = () => {}"),
    env: { account: "123456789012", region: "ap-southeast-2" },
  }),
);

test("不新建贵的共用资源", () => {
  for (const type of [
    "AWS::EC2::VPC",
    "AWS::EC2::NatGateway",
    "AWS::ElasticLoadBalancingV2::LoadBalancer",
    "AWS::RDS::DBCluster",
    "AWS::ECS::Cluster",
  ]) {
    template.resourceCountIs(type, 0);
  }
});

test("删除环境时，什么都不留下", () => {
  for (const [id, resource] of Object.entries(template.toJSON().Resources)) {
    const policy = (resource as { DeletionPolicy?: string }).DeletionPolicy;
    assert.ok(policy === undefined || policy === "Delete", `${id} 删除后会留下`);
  }
});

test("建好库、跑完迁移，才启动 Go", () => {
  template.hasResource("AWS::ECS::Service", { DependsOn: Match.arrayWith(["Database"]) });
});

test("Go 和 Node 读不到 staging 的密钥", () => {
  const policies = template.findResources("AWS::IAM::Policy");
  const allowed = Object.entries(policies)
    .filter(([, policy]) => JSON.stringify(policy).includes("team-ticket-staging/go"))
    .map(([id]) => id);
  assert.equal(allowed.length, 1);
  assert.match(allowed[0] ?? "", /^DatabaseFunction/);
});
