"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@team-ticket/ui/components/button";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

import type { Ticket } from "./ticket-status";

// 只有没人接的工单才显示。两个人同时点，由数据库决定谁抢到
export default function ClaimButton({
	teamId,
	ticket,
	...props
}: { teamId: string; ticket: Ticket } & Pick<
	React.ComponentProps<typeof Button>,
	"size" | "variant" | "className"
>) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const claim = useMutation(
		trpc.ticket.claim.mutationOptions({
			onSuccess: () => toast.success("抢单成功"),
			onError: (error) => toast.error(error.message),
			onSettled: () =>
				queryClient.invalidateQueries(trpc.ticket.list.queryFilter({ teamId })),
		}),
	);

	if (ticket.status !== "open" || ticket.assigneeId) return null;
	return (
		<Button
			disabled={claim.isPending}
			onClick={() => claim.mutate({ teamId, ticketId: ticket.id })}
			{...props}
		>
			抢单
		</Button>
	);
}
