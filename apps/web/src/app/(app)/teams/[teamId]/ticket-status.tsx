import type { AppRouter } from "@team-ticket/api/routers/index";
import { cn } from "@team-ticket/ui/lib/utils";
import type { inferRouterOutputs } from "@trpc/server";
import { CircleCheckIcon, CircleDashedIcon, CircleDotIcon } from "lucide-react";

export type Ticket = inferRouterOutputs<AppRouter>["ticket"]["list"][number];

export const statuses = {
	open: {
		label: "待处理",
		icon: CircleDashedIcon,
		color: "text-status-open",
	},
	in_progress: {
		label: "处理中",
		icon: CircleDotIcon,
		color: "text-status-progress",
	},
	closed: {
		label: "已关闭",
		icon: CircleCheckIcon,
		color: "text-status-closed",
	},
} as const;

export function TicketStatus({ status }: { status: Ticket["status"] }) {
	const { label, icon: Icon, color } = statuses[status];
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center gap-1.5 font-medium text-sm",
				color,
			)}
		>
			<Icon aria-hidden className="size-4" />
			{label}
		</span>
	);
}
