import { z } from "zod";

import { prioritySchema } from "../go-client";
import { protectedProcedure, router } from "../index";

const ticketContent = z.object({
	title: z.string().trim().min(1).max(200),
	description: z.string().max(5000).default(""),
	// 可以不传：用户浏览器里还开着的旧页面没有这一项
	priority: prioritySchema.optional(),
});
const ticketId = z.object({ teamId: z.uuid(), ticketId: z.uuid() });

export const ticketRouter = router({
	list: protectedProcedure
		.input(z.object({ teamId: z.uuid() }))
		.query(({ ctx, input }) =>
			ctx.go.listTickets(ctx.session.user.id, input.teamId),
		),
	create: protectedProcedure
		.input(ticketContent.extend({ teamId: z.uuid() }))
		.mutation(({ ctx, input: { teamId, ...ticket } }) =>
			ctx.go.createTicket(ctx.session.user.id, teamId, ticket),
		),
	claim: protectedProcedure
		.input(ticketId)
		.mutation(({ ctx, input }) =>
			ctx.go.claimTicket(ctx.session.user.id, input.teamId, input.ticketId),
		),
	update: protectedProcedure
		.input(
			// version 是打开编辑时看到的版本号，用来发现别人的修改
			ticketContent.extend({
				...ticketId.shape,
				version: z.number().int().min(1),
			}),
		)
		.mutation(({ ctx, input: { teamId, ticketId, ...ticket } }) =>
			ctx.go.updateTicket(ctx.session.user.id, teamId, ticketId, ticket),
		),
	close: protectedProcedure
		.input(ticketId)
		.mutation(({ ctx, input }) =>
			ctx.go.closeTicket(ctx.session.user.id, input.teamId, input.ticketId),
		),
});
