"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { AppRouter } from "@team-ticket/api/routers/index";
import { Button } from "@team-ticket/ui/components/button";
import { Input } from "@team-ticket/ui/components/input";
import { Label } from "@team-ticket/ui/components/label";
import { Textarea } from "@team-ticket/ui/components/textarea";
import type { inferRouterOutputs } from "@trpc/server";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

type Ticket = inferRouterOutputs<AppRouter>["ticket"]["list"][number];

const statusLabels = {
	open: "待处理",
	in_progress: "处理中",
	closed: "已关闭",
} as const;

export default function TicketItem({
	teamId,
	ticket,
}: {
	teamId: string;
	ticket: Ticket;
}) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	// 打开编辑时，把内容和版本号一起记下来。
	// 编辑期间列表可能自动刷新，不能改用新的版本号，否则会覆盖别人的修改。
	const [draft, setDraft] = useState<Pick<
		Ticket,
		"title" | "description" | "version"
	> | null>(null);

	// 成功或失败都刷新列表，出现冲突时也能看到最新内容
	const refresh = () =>
		queryClient.invalidateQueries(trpc.ticket.list.queryFilter({ teamId }));
	const onError = (error: { message: string }) => toast.error(error.message);
	const claim = useMutation(
		trpc.ticket.claim.mutationOptions({
			onSuccess: () => toast.success("抢单成功"),
			onError,
			onSettled: refresh,
		}),
	);
	const close = useMutation(
		trpc.ticket.close.mutationOptions({ onError, onSettled: refresh }),
	);
	const update = useMutation(
		trpc.ticket.update.mutationOptions({
			onSuccess: () => setDraft(null),
			onError,
			onSettled: refresh,
		}),
	);
	const target = { teamId, ticketId: ticket.id };

	return (
		<li className="space-y-2 py-3">
			<div className="flex justify-between gap-4">
				<span className="font-medium break-words">{ticket.title}</span>
				<span className="shrink-0">{statusLabels[ticket.status]}</span>
			</div>
			{ticket.description && (
				<p className="text-muted-foreground break-words whitespace-pre-wrap">
					{ticket.description}
				</p>
			)}
			<div className="flex items-center justify-between gap-4">
				<p className="text-muted-foreground text-xs">
					负责人：{ticket.assigneeName ?? "暂无"}
				</p>
				{ticket.status !== "closed" && !draft && (
					<div className="flex gap-2">
						{ticket.status === "open" && !ticket.assigneeId && (
							<Button
								disabled={claim.isPending}
								onClick={() => claim.mutate(target)}
								size="sm"
							>
								抢单
							</Button>
						)}
						<Button
							onClick={() =>
								setDraft({
									title: ticket.title,
									description: ticket.description,
									version: ticket.version,
								})
							}
							size="sm"
							variant="outline"
						>
							编辑
						</Button>
						<Button
							disabled={close.isPending}
							onClick={() => {
								if (window.confirm("关闭后不能再修改，确定关闭？")) {
									close.mutate(target);
								}
							}}
							size="sm"
							variant="outline"
						>
							关闭
						</Button>
					</div>
				)}
			</div>
			{draft && (
				<form
					className="space-y-3"
					onSubmit={(event) => {
						event.preventDefault();
						update.mutate({ ...target, ...draft });
					}}
				>
					<div className="space-y-2">
						<Label htmlFor={`title-${ticket.id}`}>标题</Label>
						<Input
							id={`title-${ticket.id}`}
							maxLength={200}
							onChange={(event) =>
								setDraft({ ...draft, title: event.target.value })
							}
							required
							value={draft.title}
						/>
					</div>
					<div className="space-y-2">
						<Label htmlFor={`description-${ticket.id}`}>描述</Label>
						<Textarea
							id={`description-${ticket.id}`}
							maxLength={5000}
							onChange={(event) =>
								setDraft({ ...draft, description: event.target.value })
							}
							value={draft.description}
						/>
					</div>
					<div className="flex gap-2">
						<Button
							disabled={update.isPending || !draft.title.trim()}
							size="sm"
							type="submit"
						>
							{update.isPending ? "保存中…" : "保存"}
						</Button>
						<Button
							disabled={update.isPending}
							onClick={() => setDraft(null)}
							size="sm"
							type="button"
							variant="outline"
						>
							取消
						</Button>
					</div>
				</form>
			)}
		</li>
	);
}
