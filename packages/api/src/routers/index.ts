import { protectedProcedure, publicProcedure, router } from "../index";
import { contactRouter } from "./contact";
import { memberRouter } from "./member";
import { notificationRouter } from "./notification";
import { teamRouter } from "./team";
import { ticketRouter } from "./ticket";

export const appRouter = router({
	healthCheck: publicProcedure.query(() => {
		return "OK";
	}),
	// 手机 App 的示例页还在用，做 App 时再换掉
	privateData: protectedProcedure.query(({ ctx }) => ({
		message: "This is private",
		user: ctx.session.user,
	})),
	contact: contactRouter,
	member: memberRouter,
	notification: notificationRouter,
	team: teamRouter,
	ticket: ticketRouter,
});
export type AppRouter = typeof appRouter;
