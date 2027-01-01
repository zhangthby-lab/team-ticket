import { z } from "zod";

import { protectedProcedure, router } from "../index";

export const notificationRouter = router({
	list: protectedProcedure.query(({ ctx }) =>
		ctx.go.listNotifications(ctx.session.user.id),
	),
	// before 是用户看到的最新一条的时间，之后才到的通知仍然是未读
	read: protectedProcedure
		.input(z.object({ before: z.iso.datetime({ offset: true }) }))
		.mutation(({ ctx, input }) =>
			ctx.go.readNotifications(ctx.session.user.id, input.before),
		),
});
