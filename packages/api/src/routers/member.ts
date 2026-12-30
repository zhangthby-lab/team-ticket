import { z } from "zod";

import { protectedProcedure, router } from "../index";

const teamId = z.object({ teamId: z.uuid() });
// userId 是要操作的成员；谁在操作，只看登录会话
const target = teamId.extend({ userId: z.string().min(1) });

export const memberRouter = router({
	list: protectedProcedure
		.input(teamId)
		.query(({ ctx, input }) =>
			ctx.go.listMembers(ctx.session.user.id, input.teamId),
		),
	add: protectedProcedure
		.input(teamId.extend({ email: z.string().trim().pipe(z.email()) }))
		.mutation(({ ctx, input }) =>
			ctx.go.addMember(ctx.session.user.id, input.teamId, input.email),
		),
	updateRole: protectedProcedure
		.input(target.extend({ role: z.enum(["admin", "member"]) }))
		.mutation(({ ctx, input }) =>
			ctx.go.updateMemberRole(
				ctx.session.user.id,
				input.teamId,
				input.userId,
				input.role,
			),
		),
	remove: protectedProcedure
		.input(target)
		.mutation(({ ctx, input }) =>
			ctx.go.removeMember(ctx.session.user.id, input.teamId, input.userId),
		),
});
