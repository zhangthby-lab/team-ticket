# team-ticket 协作规则

团队工单系统，全栈练习项目，用来准备**全栈岗**面试。计划和架构图在上一级目录的 `docs/`（`learning-plan.md`、`architecture.png`）。

## 怎么和用户协作

- 用中文。用户是前端背景，**不会 Go**，部署和后端是初学者。
- 大部分代码由 AI 写；重点代码（如抢单 SQL、权限、幂等消费）带着用户写。
- 先讲再问，**一次只问一个问题**。多用表格、例子和 JS/TS 类比，顺带说明对应的面试题。
- 已计划的功能都保留。时间不够就按优先级往后排，不要自行砍掉。
- Agent 相关内容暂停，用户提出后再加。
- 用户要求时才提交 Git。
- 学完一块，把面试题补进上一级目录的 `docs/interview.md`：答案一两句话，突出重点，再加一句能拉开差距的“加分句”（说代价、说数字、说故障怎么办），只写项目里有依据的。
- `docs/note.md` 是用户自己的笔记，不要改。

## Go 代码注释

- 写 Go 代码必须加中文语法注释，以 `【语法】` 开头，和业务注释分开。
- 新语法第一次出现时讲清楚，尽量类比 JS/TS，不逐行重复。
- 基础写法的小抄在 `apps/go-service/internal/store/store.go` 开头。

## 架构约定

请求路径：网页 → Node（`apps/server`、`packages/api`）→ Go（`apps/go-service`）→ PostgreSQL。

- 团队、工单等业务数据只由 Go 读写；Node 只读写登录相关的表。
- 用户 ID 只能来自登录会话，由 Node 签发 60 秒有效的内部令牌传给 Go，不能来自请求参数。
- 每个业务接口都要检查团队成员身份。不是成员时和“不存在”一样返回 404。
- 多步写入放在同一个事务里。SQL 用 `$1` 占位符传参，不拼接用户输入。
- Go 直接用 `pgx` 写 SQL，不用 ORM 或 `sqlc`。
- 表结构只在 `packages/db/src/schema` 里改，再生成迁移；不要用 `db:push`，不要改已经执行过的迁移。
- Redis 只用来做缓存和限流，数据丢了也没关系；Redis 出错时照常处理请求。
- 密钥只放在 `.env`，不提交、不打印。新增变量时同步更新 `.env.schema` 或 `.env.example`。

## 常用命令（在本目录运行）

| 命令 | 作用 |
|---|---|
| `pnpm db:start` | 启动本地 PostgreSQL（5433）和 Redis（6379） |
| `pnpm dev:core` | 启动网页 3001、Node 3000、Go 8080 |
| `pnpm db:generate` | 根据表结构生成迁移 |
| `pnpm --filter @team-ticket/db db:migrate` | 执行迁移 |
| `pnpm check-types` | 类型检查 |
| `pnpm --filter go-service test` | Go 测试，需要先启动数据库 |

用户可能正开着 `dev` 或数据库。启动前先看端口有没有被占用，不要重复启动，也不要停掉用户的进程。

## 改完代码后

运行类型检查；改了 Go 还要运行 `gofmt` 和 Go 测试。如实说明哪些验证过、哪些没有。
