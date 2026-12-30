import { z } from "zod";

import { protectedProcedure, router } from "../index";

const teamId = z.object({ teamId: z.uuid() });

export const contactRouter = router({
	list: protectedProcedure
		.input(teamId)
		.query(({ ctx, input }) =>
			ctx.go.listContacts(ctx.session.user.id, input.teamId),
		),
	search: protectedProcedure
		.input(teamId.extend({ keyword: z.string().trim().min(1).max(50) }))
		.query(({ ctx, input }) =>
			ctx.go.searchGithubUsers(
				ctx.session.user.id,
				input.teamId,
				input.keyword,
			),
		),
	add: protectedProcedure
		.input(teamId.extend({ login: z.string().min(1).max(39) }))
		.mutation(({ ctx, input }) =>
			ctx.go.addContact(ctx.session.user.id, input.teamId, input.login),
		),
	remove: protectedProcedure
		.input(teamId.extend({ contactId: z.uuid() }))
		.mutation(({ ctx, input }) =>
			ctx.go.removeContact(ctx.session.user.id, input.teamId, input.contactId),
		),
});
