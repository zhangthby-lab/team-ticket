import { fileURLToPath } from "node:url";
import {
  CfnOutput,
  CustomResource,
  Duration,
  FileSystem,
  RemovalPolicy,
  SecretValue,
  Stack,
  type StackProps,
} from "aws-cdk-lib";
import { EndpointType, LambdaRestApi } from "aws-cdk-lib/aws-apigateway";
import {
  CfnSecurityGroupIngress,
  Port,
  SecurityGroup,
  SubnetType,
  Vpc,
} from "aws-cdk-lib/aws-ec2";
import { Platform } from "aws-cdk-lib/aws-ecr-assets";
import {
  Cluster,
  ContainerImage,
  CpuArchitecture,
  FargateService,
  FargateTaskDefinition,
  LogDriver,
  OperatingSystemFamily,
  Secret as EcsSecret,
} from "aws-cdk-lib/aws-ecs";
import { Architecture, Code, Function as LambdaFunction, Runtime } from "aws-cdk-lib/aws-lambda";
import { NodejsFunction, OutputFormat } from "aws-cdk-lib/aws-lambda-nodejs";
import { LogGroup, RetentionDays } from "aws-cdk-lib/aws-logs";
import { Secret } from "aws-cdk-lib/aws-secretsmanager";
import { DnsRecordType, PrivateDnsNamespace } from "aws-cdk-lib/aws-servicediscovery";
import { Provider } from "aws-cdk-lib/custom-resources";
import type { Construct } from "constructs";
import { createEventQueue } from "./event-queue.ts";

const repo = (path: string) => fileURLToPath(new URL(`../../../${path}`, import.meta.url));

type PreviewStackProps = StackProps & {
  envName: string;
  webUrl: string;
  nodeCode?: Code; // 测试时传假的代码，不用先打包
};

// 一个分支的全套后端：
//   前端 Worker → API Gateway → Node（Lambda）→ Go（Fargate）→ 共用 Aurora 里的独立数据库
// 共用 staging 的：VPC、NAT、ECS 集群、Aurora 集群。其他都是自己的，删掉堆栈就一起删掉。
export class PreviewStack extends Stack {
  constructor(scope: Construct, id: string, { envName, webUrl, nodeCode, ...props }: PreviewStackProps) {
    super(scope, id, props);

    // ---- 引用已有的资源，不会新建，也不会改它们 ----
    const vpc = Vpc.fromLookup(this, "Vpc", { vpcName: "team-ticket-staging-vpc" });
    const vpcSubnets = { subnetType: SubnetType.PRIVATE_WITH_EGRESS };
    const cluster = Cluster.fromClusterAttributes(this, "Cluster", {
      clusterName: "team-ticket-staging",
      vpc,
    });
    const databaseGroup = SecurityGroup.fromLookupByName(this, "DbGroup", "team-ticket-staging-db", vpc);
    const adminSecret = Secret.fromSecretNameV2(this, "AdminSecret", "team-ticket-staging/go");

    // ---- 网络 ----
    // 这个环境里的 Node、Go、建库程序用同一个安全组：互相能访问 8080，也能访问数据库
    const group = new SecurityGroup(this, "AppGroup", { vpc, description: `preview ${envName}` });
    group.addIngressRule(group, Port.tcp(8080));
    // 唯一一处会动到 staging 的地方：给数据库的安全组加一条入站规则，删除环境时自动去掉
    const databaseAccess = new CfnSecurityGroupIngress(this, "DbAccess", {
      groupId: databaseGroup.securityGroupId,
      sourceSecurityGroupId: group.securityGroupId,
      ipProtocol: "tcp",
      fromPort: 5432,
      toPort: 5432,
      description: `preview ${envName}`,
    });
    const network = { vpc, vpcSubnets, securityGroups: [group] };

    // ---- 密钥和数据库 ----
    const secret = new Secret(this, "Secret", {
      secretName: `team-ticket-preview/${envName}`,
      // 先放一个空的，真正的值由建库程序随机生成，不会出现在模板里
      secretObjectValue: { ENV: SecretValue.unsafePlainText(envName) },
      removalPolicy: RemovalPolicy.DESTROY,
    });
    const logs = (name: string) =>
      new LogGroup(this, name, {
        retention: RetentionDays.THREE_DAYS,
        removalPolicy: RemovalPolicy.DESTROY,
      });

    const migrations = repo("packages/db/src/migrations");
    const databaseFunction = new NodejsFunction(this, "DatabaseFunction", {
      ...network,
      entry: fileURLToPath(new URL("./database-handler.ts", import.meta.url)),
      depsLockFilePath: repo("pnpm-lock.yaml"),
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64,
      memorySize: 512,
      timeout: Duration.minutes(5),
      logGroup: logs("DatabaseLogs"),
      environment: {
        ADMIN_SECRET_ID: adminSecret.secretName,
        APP_SECRET_ID: secret.secretArn,
        DATABASE_NAME: `preview_${envName.replaceAll("-", "_")}`,
      },
      bundling: {
        format: OutputFormat.ESM,
        // pg 是老式的 CommonJS 包，打成 ESM 后要自己补上 require
        banner: 'import{createRequire}from"node:module";const require=createRequire(import.meta.url);',
        externalModules: ["@aws-sdk/*", "pg-native"],
        commandHooks: {
          beforeBundling: () => [],
          beforeInstall: () => [],
          afterBundling: (_input, output) => [
            `cp -R "${migrations}" "${output}/migrations"`,
            `cp "${repo("apps/server/dist-lambda/rds.pem")}" "${output}/rds.pem"`,
          ],
        },
      },
    });
    adminSecret.grantRead(databaseFunction);
    secret.grantRead(databaseFunction);
    secret.grantWrite(databaseFunction);

    const database = new CustomResource(this, "Database", {
      serviceToken: new Provider(this, "DatabaseProvider", {
        onEventHandler: databaseFunction,
        logGroup: logs("ProviderLogs"),
      }).serviceToken,
      // 迁移文件变了，这个值就会变，CloudFormation 才会再运行一次迁移
      properties: { migrations: FileSystem.fingerprint(migrations) },
    });
    database.node.addDependency(databaseAccess);

    // ---- Go ----
    const queue = createEventQueue(this, envName);
    const goLogs = logs("GoLogs");
    const task = new FargateTaskDefinition(this, "GoTask", {
      cpu: 256,
      memoryLimitMiB: 512,
      runtimePlatform: {
        cpuArchitecture: CpuArchitecture.ARM64,
        operatingSystemFamily: OperatingSystemFamily.LINUX,
      },
    });
    queue.grantSendMessages(task.taskRole);
    queue.grantConsumeMessages(task.taskRole);
    task.addContainer("go", {
      // 自动打包镜像并上传，代码没变就不会重新打包
      image: ContainerImage.fromAsset(repo("apps/go-service"), { platform: Platform.LINUX_ARM64 }),
      portMappings: [{ containerPort: 8080 }],
      environment: {
        PORT: "8080",
        AWS_REGION: this.region,
        REDIS_URL: "redis://127.0.0.1:6379",
        SQS_QUEUE_URL: queue.queueUrl,
      },
      secrets: {
        DATABASE_URL: EcsSecret.fromSecretsManager(secret, "GO_DATABASE_URL"),
        INTERNAL_JWT_SECRET: EcsSecret.fromSecretsManager(secret, "INTERNAL_JWT_SECRET"),
      },
      logging: LogDriver.awsLogs({ logGroup: goLogs, streamPrefix: "go" }),
    });
    task.addContainer("redis", {
      image: ContainerImage.fromRegistry("public.ecr.aws/docker/library/redis:8-alpine"),
      command: ["redis-server", "--save", "", "--maxmemory", "64mb", "--maxmemory-policy", "allkeys-lru"],
      essential: false,
      enableRestartPolicy: true,
      logging: LogDriver.awsLogs({ logGroup: goLogs, streamPrefix: "redis" }),
    });

    // 不接 staging 的 ALB，而是在 VPC 内部给 Go 一个域名，这样不用改 staging 的灰度规则
    const namespace = new PrivateDnsNamespace(this, "Namespace", {
      name: `${envName}.team-ticket.internal`,
      vpc,
    });
    const goService = new FargateService(this, "GoService", {
      cluster,
      taskDefinition: task,
      desiredCount: 1,
      minHealthyPercent: 100,
      circuitBreaker: { rollback: true },
      vpcSubnets,
      securityGroups: [group],
      cloudMapOptions: {
        name: "go",
        cloudMapNamespace: namespace,
        dnsRecordType: DnsRecordType.A,
        dnsTtl: Duration.seconds(10),
      },
    });
    // 先建好库、跑完迁移，再启动
    goService.node.addDependency(database);

    // ---- Node ----
    const nodeFunction = new LambdaFunction(this, "NodeFunction", {
      ...network,
      runtime: Runtime.NODEJS_24_X,
      architecture: Architecture.ARM_64,
      handler: "lambda.handler",
      code: nodeCode ?? Code.fromAsset(repo("apps/server/dist-lambda")),
      memorySize: 512,
      timeout: Duration.seconds(26),
      logGroup: logs("NodeLogs"),
      environment: {
        NODE_ENV: "production",
        SECRET_ID: secret.secretArn,
        GO_SERVICE_URL: `http://go.${namespace.namespaceName}:8080`,
        BETTER_AUTH_URL: webUrl,
        CORS_ORIGIN: webUrl,
      },
    });
    secret.grantRead(nodeFunction);
    nodeFunction.node.addDependency(database);

    const api = new LambdaRestApi(this, "Api", {
      restApiName: `team-ticket-${envName}`,
      handler: nodeFunction,
      endpointTypes: [EndpointType.REGIONAL],
      deployOptions: { stageName: "preview" },
      cloudWatchRole: false,
    });

    // preview.sh 用这两个值去发布前端
    new CfnOutput(this, "ApiUrl", { value: api.url });
    new CfnOutput(this, "WebUrl", { value: webUrl });
  }
}
