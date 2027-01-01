"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@team-ticket/ui/components/button";
import { ConfirmDialog } from "@team-ticket/ui/components/confirm-dialog";
import {
	DialogDescription,
	DialogTitle,
} from "@team-ticket/ui/components/dialog";
import { Input } from "@team-ticket/ui/components/input";
import { Label } from "@team-ticket/ui/components/label";
import { Textarea } from "@team-ticket/ui/components/textarea";
import { useState } from "react";
import { toast } from "sonner";

import { formatDateTime } from "@/utils/format";
import { useTRPC } from "@/utils/trpc";

import ClaimButton from "./claim-button";
import { PriorityField, priorityLabel } from "./ticket-priority";
import { type Ticket, TicketStatus } from "./ticket-status";

export default function TicketDetail({
	teamId,
	ticket,
}: {
	teamId: string;
	ticket: Ticket;
}) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [confirming, setConfirming] = useState(false);
	// 打开编辑时，把内容和版本号一起记下来。
	// 编辑期间列表可能自动刷新，不能改用新的版本号，否则会覆盖别人的修改。
	const [draft, setDraft] = useState<Pick<
		Ticket,
		"title" | "description" | "priority" | "version"
	> | null>(null);

	// 成功或失败都刷新列表，出现冲突时也能看到最新内容
	const refresh = () =>
		queryClient.invalidateQueries(trpc.ticket.list.queryFilter({ teamId }));
	const onError = (error: { message: string }) => toast.error(error.message);
	const close = useMutation(
		trpc.ticket.close.mutationOptions({
			onSuccess: () => toast.success("工单已关闭"),
			onError,
			onSettled: refresh,
		}),
	);
	const update = useMutation(
		trpc.ticket.update.mutationOptions({
			onSuccess: () => setDraft(null),
			onError,
			onSettled: refresh,
		}),
	);
	const target = { teamId, ticketId: ticket.id };

	if (draft) {
		return (
			<form
				className="flex flex-1 flex-col gap-5 p-6"
				onSubmit={(event) => {
					event.preventDefault();
					update.mutate({ ...target, ...draft });
				}}
			>
				<DialogTitle>编辑工单</DialogTitle>
				<div className="space-y-2">
					<Label htmlFor="edit-title">标题</Label>
					<Input
						id="edit-title"
						maxLength={200}
						onChange={(event) =>
							setDraft({ ...draft, title: event.target.value })
						}
						required
						value={draft.title}
					/>
				</div>
				<div className="space-y-2">
					<Label htmlFor="edit-description">描述</Label>
					<Textarea
						className="min-h-48"
						id="edit-description"
						maxLength={5000}
						onChange={(event) =>
							setDraft({ ...draft, description: event.target.value })
						}
						value={draft.description}
					/>
				</div>
				<PriorityField
					onValueChange={(priority) => setDraft({ ...draft, priority })}
					value={draft.priority}
				/>
				<div className="flex gap-2">
					<Button
						disabled={update.isPending || !draft.title.trim()}
						type="submit"
					>
						{update.isPending ? "保存中…" : "保存"}
					</Button>
					<Button
						disabled={update.isPending}
						onClick={() => setDraft(null)}
						type="button"
						variant="outline"
					>
						取消
					</Button>
				</div>
			</form>
		);
	}

	return (
		<div className="flex flex-1 flex-col">
			<div className="flex-1 p-6">
				<TicketStatus status={ticket.status} />
				<DialogTitle className="mt-3 pr-6 text-lg leading-snug break-words">
					{ticket.title}
				</DialogTitle>
				<dl className="mt-5 grid grid-cols-[auto_1fr] gap-x-6 gap-y-2.5 border-y py-4 text-sm">
					<dt className="text-muted-foreground">优先级</dt>
					<dd>{priorityLabel(ticket.priority)}</dd>
					<dt className="text-muted-foreground">负责人</dt>
					<dd>{ticket.assigneeName ?? "还没有人接"}</dd>
					<dt className="text-muted-foreground">创建时间</dt>
					<dd>{formatDateTime(ticket.createdAt)}</dd>
				</dl>
				<DialogDescription className="mt-5 text-foreground leading-relaxed break-words whitespace-pre-wrap">
					{ticket.description || "没有填写描述。"}
				</DialogDescription>
			</div>
			{ticket.status !== "closed" && (
				<div className="sticky bottom-0 flex flex-wrap gap-2 border-t bg-popover px-6 py-4">
					<ClaimButton teamId={teamId} ticket={ticket} />
					<Button
						onClick={() =>
							setDraft({
								title: ticket.title,
								description: ticket.description,
								priority: ticket.priority,
								version: ticket.version,
							})
						}
						variant="outline"
					>
						编辑
					</Button>
					<Button
						disabled={close.isPending}
						onClick={() => setConfirming(true)}
						variant="ghost"
					>
						关闭工单
					</Button>
				</div>
			)}
			<ConfirmDialog
				confirmLabel="关闭工单"
				description="关闭后不能再修改，也不能重新打开。"
				onConfirm={() => close.mutate(target)}
				onOpenChange={setConfirming}
				open={confirming}
				title="关闭这张工单？"
			/>
		</div>
	);
}
