import { z } from "zod";

import { protectedProcedure, router } from "../index";

export const ticketRouter = router({
	list: protectedProcedure
		.input(z.object({ teamId: z.uuid() }))
		.query(({ ctx, input }) =>
			ctx.go.listTickets(ctx.session.user.id, input.teamId),
		),
	create: protectedProcedure
		.input(
			z.object({
				teamId: z.uuid(),
				title: z.string().trim().min(1).max(200),
				description: z.string().max(5000).default(""),
			}),
		)
		.mutation(({ ctx, input: { teamId, ...ticket } }) =>
			ctx.go.createTicket(ctx.session.user.id, teamId, ticket),
		),
	claim: protectedProcedure
		.input(z.object({ teamId: z.uuid(), ticketId: z.uuid() }))
		.mutation(({ ctx, input }) =>
			ctx.go.claimTicket(ctx.session.user.id, input.teamId, input.ticketId),
		),
});
