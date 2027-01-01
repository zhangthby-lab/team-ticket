import { sql } from "drizzle-orm";
import {
	bigint,
	check,
	index,
	integer,
	jsonb,
	pgTable,
	primaryKey,
	text,
	timestamp,
	unique,
	uuid,
} from "drizzle-orm/pg-core";

import { user } from "./auth";

const createdAt = () =>
	timestamp("created_at", { withTimezone: true }).defaultNow().notNull();
const updatedAt = () =>
	timestamp("updated_at", { withTimezone: true }).defaultNow().notNull();

export const team = pgTable("team", {
	id: uuid("id").defaultRandom().primaryKey(),
	name: text("name").notNull(),
	createdBy: text("created_by").references(() => user.id, {
		onDelete: "set null",
	}),
	createdAt: createdAt(),
});

// 用户和团队是多对多，角色属于"人和团队的关系"，所以放在关联表里
export const teamMember = pgTable(
	"team_member",
	{
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		teamId: uuid("team_id")
			.notNull()
			.references(() => team.id, { onDelete: "cascade" }),
		role: text("role").notNull(),
		createdAt: createdAt(),
	},
	(table) => [
		// 联合主键自带唯一约束：一个人在一个团队里只能有一条记录
		primaryKey({ columns: [table.userId, table.teamId] }),
		index("team_member_team_id_idx").on(table.teamId),
		check("team_member_role_check", sql`${table.role} in ('admin', 'member')`),
	],
);

export const contact = pgTable(
	"contact",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		teamId: uuid("team_id")
			.notNull()
			.references(() => team.id, { onDelete: "cascade" }),
		// GitHub 用户名可以改，数字 ID 不会变
		githubId: bigint("github_id", { mode: "number" }).notNull(),
		githubLogin: text("github_login").notNull(),
		name: text("name"),
		avatarUrl: text("avatar_url"),
		note: text("note").default("").notNull(),
		createdBy: text("created_by").references(() => user.id, {
			onDelete: "set null",
		}),
		createdAt: createdAt(),
	},
	(table) => [
		unique("contact_team_github_unique").on(table.teamId, table.githubId),
	],
);

export const ticket = pgTable(
	"ticket",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		teamId: uuid("team_id")
			.notNull()
			.references(() => team.id, { onDelete: "cascade" }),
		title: text("title").notNull(),
		description: text("description").default("").notNull(),
		status: text("status").default("open").notNull(),
		// 有默认值：旧工单自动变成 normal，还没更新的旧代码不填也能新建
		priority: text("priority").default("normal").notNull(),
		// 乐观锁：标题或描述每改一次就加 1，保存时用它判断内容有没有被别人改过
		version: integer("version").default(1).notNull(),
		// 人离开后工单要保留，所以是 set null，不是 cascade
		assigneeId: text("assignee_id").references(() => user.id, {
			onDelete: "set null",
		}),
		createdBy: text("created_by").references(() => user.id, {
			onDelete: "set null",
		}),
		createdAt: createdAt(),
		updatedAt: updatedAt(),
	},
	(table) => [
		// 等号查询的列在前（team_id、status），排序的列在后（created_at）
		index("ticket_team_status_created_idx").on(
			table.teamId,
			table.status,
			table.createdAt.desc(),
		),
		index("ticket_assignee_id_idx").on(table.assigneeId),
		check(
			"ticket_status_check",
			sql`${table.status} in ('open', 'in_progress', 'closed')`,
		),
		check(
			"ticket_priority_check",
			sql`${table.priority} in ('low', 'normal', 'high')`,
		),
	],
);

// 待发送的消息（Outbox）。和业务数据在同一个事务里写入，所以抢单成功就一定有消息。
// 发到 SQS 成功后删除，平时这张表是空的
export const outbox = pgTable(
	"outbox",
	{
		id: uuid("id").defaultRandom().primaryKey(),
		payload: jsonb("payload").notNull(),
		createdAt: createdAt(),
	},
	(table) => [index("outbox_created_at_idx").on(table.createdAt)],
);

export const notification = pgTable(
	"notification",
	{
		// 直接用消息的 id 当主键：同一条消息收到两次，第二次写不进去
		id: uuid("id").primaryKey(),
		userId: text("user_id")
			.notNull()
			.references(() => user.id, { onDelete: "cascade" }),
		ticketId: uuid("ticket_id")
			.notNull()
			.references(() => ticket.id, { onDelete: "cascade" }),
		// 谁触发的，比如抢单的人
		actorId: text("actor_id").references(() => user.id, {
			onDelete: "set null",
		}),
		kind: text("kind").notNull(),
		// 空的表示未读
		readAt: timestamp("read_at", { withTimezone: true }),
		createdAt: createdAt(),
	},
	(table) => [
		index("notification_user_created_idx").on(
			table.userId,
			table.createdAt.desc(),
		),
		// 外键不会自动建索引，没有它，删除工单时要扫整张表
		index("notification_ticket_id_idx").on(table.ticketId),
	],
);
