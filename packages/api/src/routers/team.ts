import { z } from "zod";

import { protectedProcedure, router } from "../index";

export const teamRouter = router({
	list: protectedProcedure.query(({ ctx }) =>
		ctx.go.listTeams(ctx.session.user.id),
	),
	get: protectedProcedure
		.input(z.object({ teamId: z.uuid() }))
		.query(({ ctx, input }) =>
			ctx.go.getTeam(ctx.session.user.id, input.teamId),
		),
	create: protectedProcedure
		.input(z.object({ name: z.string().trim().min(1).max(50) }))
		.mutation(({ ctx, input }) =>
			ctx.go.createTeam(ctx.session.user.id, input),
		),
});
