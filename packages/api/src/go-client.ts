import { TRPCError } from "@trpc/server";
import { SignJWT } from "jose";
import { z } from "zod";

export const teamSchema = z.object({
	id: z.uuid(),
	name: z.string(),
	role: z.enum(["admin", "member"]),
	createdAt: z.string(),
});

export const prioritySchema = z.enum(["low", "normal", "high"]);

export const ticketSchema = z.object({
	id: z.uuid(),
	title: z.string(),
	description: z.string(),
	status: z.enum(["open", "in_progress", "closed"]),
	priority: prioritySchema,
	version: z.number().int(),
	assigneeId: z.string().nullable(),
	assigneeName: z.string().nullable(),
	createdAt: z.string(),
});

type TicketInput = {
	title: string;
	description: string;
	priority?: z.infer<typeof prioritySchema>;
};

export const memberSchema = z.object({
	userId: z.string(),
	name: z.string(),
	email: z.string(),
	role: z.enum(["admin", "member"]),
	joinedAt: z.string(),
});

const githubUserSchema = z.object({
	githubId: z.number(),
	login: z.string(),
	name: z.string().nullable(),
	avatarUrl: z.string().nullable(),
});

export const contactSchema = githubUserSchema.extend({
	id: z.uuid(),
	createdAt: z.string(),
});

const notificationsSchema = z.object({
	items: z.array(
		z.object({
			id: z.uuid(),
			// 以后会有新的类型，不写死，旧页面遇到不认识的也不会报错
			kind: z.string(),
			teamId: z.uuid(),
			ticketId: z.uuid(),
			ticketTitle: z.string(),
			actorName: z.string().nullable(),
			readAt: z.string().nullable(),
			createdAt: z.string(),
		}),
	),
	unread: z.number().int(),
});

const okSchema = z.object({ ok: z.literal(true) });
const errorSchema = z.object({ message: z.string() });

const errorCodes = {
	400: "BAD_REQUEST",
	403: "FORBIDDEN",
	404: "NOT_FOUND",
	409: "CONFLICT",
	429: "TOO_MANY_REQUESTS",
	503: "SERVICE_UNAVAILABLE",
} as const;

export type GoConfig = {
	GO_SERVICE_URL: string;
	INTERNAL_JWT_SECRET: string;
};

export type GoClient = ReturnType<typeof createGoClient>;

export function createGoClient(config: GoConfig) {
	const secret = new TextEncoder().encode(config.INTERNAL_JWT_SECRET);

	// 令牌只活 60 秒，只给 Go 服务用；userId 来自登录会话，不来自前端
	const signToken = (userId: string) =>
		new SignJWT()
			.setProtectedHeader({ alg: "HS256" })
			.setSubject(userId)
			.setIssuer("node-api")
			.setAudience("go-service")
			.setIssuedAt()
			.setExpirationTime("60s")
			.sign(secret);

	async function request<T extends z.ZodType>(
		userId: string,
		schema: T,
		method: "GET" | "POST" | "PATCH" | "DELETE",
		path: string,
		body?: unknown,
	): Promise<z.output<T>> {
		let response: Response;
		let data: unknown;
		try {
			response = await fetch(new URL(path, config.GO_SERVICE_URL), {
				method,
				headers: {
					Authorization: `Bearer ${await signToken(userId)}`,
					"Content-Type": "application/json",
				},
				body: body === undefined ? undefined : JSON.stringify(body),
				signal: AbortSignal.timeout(6000),
			});
			data = await response.json();
		} catch (cause) {
			// Go 没启动、网络断开或超时，都会走到这里
			throw new TRPCError({
				code: "SERVICE_UNAVAILABLE",
				message: "工单服务暂时不可用，请稍后再试",
				cause,
			});
		}

		if (!response.ok) {
			const code = errorCodes[response.status as keyof typeof errorCodes];
			const parsed = errorSchema.safeParse(data);
			throw new TRPCError({
				code: code ?? "INTERNAL_SERVER_ERROR",
				message: code && parsed.success ? parsed.data.message : "服务内部错误",
			});
		}
		return schema.parse(data);
	}

	return {
		listTeams: (userId: string) =>
			request(userId, z.array(teamSchema), "GET", "/teams"),
		createTeam: (userId: string, input: { name: string }) =>
			request(userId, teamSchema, "POST", "/teams", input),
		getTeam: (userId: string, teamId: string) =>
			request(userId, teamSchema, "GET", `/teams/${teamId}`),
		listMembers: (userId: string, teamId: string) =>
			request(userId, z.array(memberSchema), "GET", `/teams/${teamId}/members`),
		addMember: (userId: string, teamId: string, email: string) =>
			request(userId, okSchema, "POST", `/teams/${teamId}/members`, { email }),
		updateMemberRole: (
			userId: string,
			teamId: string,
			targetId: string,
			role: "admin" | "member",
		) =>
			request(
				userId,
				okSchema,
				"PATCH",
				`/teams/${teamId}/members/${encodeURIComponent(targetId)}`,
				{ role },
			),
		removeMember: (userId: string, teamId: string, targetId: string) =>
			request(
				userId,
				okSchema,
				"DELETE",
				`/teams/${teamId}/members/${encodeURIComponent(targetId)}`,
			),
		searchGithubUsers: (userId: string, teamId: string, keyword: string) =>
			request(
				userId,
				z.array(githubUserSchema),
				"GET",
				`/teams/${teamId}/github-users?${new URLSearchParams({ q: keyword })}`,
			),
		listContacts: (userId: string, teamId: string) =>
			request(
				userId,
				z.array(contactSchema),
				"GET",
				`/teams/${teamId}/contacts`,
			),
		addContact: (userId: string, teamId: string, login: string) =>
			request(userId, contactSchema, "POST", `/teams/${teamId}/contacts`, {
				login,
			}),
		removeContact: (userId: string, teamId: string, contactId: string) =>
			request(
				userId,
				okSchema,
				"DELETE",
				`/teams/${teamId}/contacts/${contactId}`,
			),
		listTickets: (userId: string, teamId: string) =>
			request(userId, z.array(ticketSchema), "GET", `/teams/${teamId}/tickets`),
		createTicket: (userId: string, teamId: string, input: TicketInput) =>
			request(userId, ticketSchema, "POST", `/teams/${teamId}/tickets`, input),
		updateTicket: (
			userId: string,
			teamId: string,
			ticketId: string,
			input: TicketInput & { version: number },
		) =>
			request(
				userId,
				ticketSchema,
				"PATCH",
				`/teams/${teamId}/tickets/${ticketId}`,
				input,
			),
		closeTicket: (userId: string, teamId: string, ticketId: string) =>
			request(
				userId,
				ticketSchema,
				"POST",
				`/teams/${teamId}/tickets/${ticketId}/close`,
			),
		claimTicket: (userId: string, teamId: string, ticketId: string) =>
			request(
				userId,
				ticketSchema,
				"POST",
				`/teams/${teamId}/tickets/${ticketId}/claim`,
			),
		listNotifications: (userId: string) =>
			request(userId, notificationsSchema, "GET", "/notifications"),
		readNotifications: (userId: string, before: string) =>
			request(userId, okSchema, "POST", "/notifications/read", { before }),
	};
}
