"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@team-ticket/ui/components/button";
import { Input } from "@team-ticket/ui/components/input";
import { Label } from "@team-ticket/ui/components/label";
import { Textarea } from "@team-ticket/ui/components/textarea";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

const statusLabels = {
	open: "待处理",
	in_progress: "处理中",
	closed: "已关闭",
} as const;

export default function Tickets({ teamId }: { teamId: string }) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const team = useQuery(trpc.team.get.queryOptions({ teamId }));
	const tickets = useQuery(trpc.ticket.list.queryOptions({ teamId }));
	const createTicket = useMutation(
		trpc.ticket.create.mutationOptions({
			onSuccess: async () => {
				setTitle("");
				setDescription("");
				await queryClient.invalidateQueries(
					trpc.ticket.list.queryFilter({ teamId }),
				);
			},
			onError: (error) => toast.error(error.message),
		}),
	);
	const claimTicket = useMutation(
		trpc.ticket.claim.mutationOptions({
			onSuccess: () => toast.success("抢单成功"),
			onError: (error) => toast.error(error.message),
			// 成功或失败都刷新列表，没抢到时也能看到是谁接走了
			onSettled: () =>
				queryClient.invalidateQueries(trpc.ticket.list.queryFilter({ teamId })),
		}),
	);

	if (team.isError) {
		return (
			<main className="mx-auto w-full max-w-2xl space-y-4 p-6">
				<p className="text-destructive" role="alert">
					{team.error.message}
				</p>
				<Link className="underline" href="/dashboard">
					返回我的团队
				</Link>
			</main>
		);
	}

	return (
		<main className="mx-auto w-full max-w-2xl space-y-6 p-6">
			<Link className="text-muted-foreground hover:underline" href="/dashboard">
				← 我的团队
			</Link>
			<h1 className="text-2xl font-semibold">{team.data?.name ?? "加载中…"}</h1>
			<form
				className="space-y-3"
				onSubmit={(event) => {
					event.preventDefault();
					createTicket.mutate({ teamId, title, description });
				}}
			>
				<div className="space-y-2">
					<Label htmlFor="ticket-title">工单标题</Label>
					<Input
						id="ticket-title"
						maxLength={200}
						onChange={(event) => setTitle(event.target.value)}
						required
						value={title}
					/>
				</div>
				<div className="space-y-2">
					<Label htmlFor="ticket-description">描述（可不填）</Label>
					<Textarea
						id="ticket-description"
						maxLength={5000}
						onChange={(event) => setDescription(event.target.value)}
						value={description}
					/>
				</div>
				<Button
					disabled={createTicket.isPending || !title.trim()}
					type="submit"
				>
					{createTicket.isPending ? "提交中…" : "新建工单"}
				</Button>
			</form>

			{tickets.isPending && <p>加载中…</p>}
			{tickets.isError && (
				<p className="text-destructive" role="alert">
					{tickets.error.message}
				</p>
			)}
			{tickets.data?.length === 0 && (
				<p className="text-muted-foreground">还没有工单。</p>
			)}
			<ul className="divide-y border-y empty:hidden">
				{tickets.data?.map((ticket) => (
					<li className="space-y-1 py-3" key={ticket.id}>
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
							{ticket.status === "open" && !ticket.assigneeId && (
								<Button
									disabled={claimTicket.isPending}
									onClick={() =>
										claimTicket.mutate({ teamId, ticketId: ticket.id })
									}
									size="sm"
								>
									抢单
								</Button>
							)}
						</div>
					</li>
				))}
			</ul>
		</main>
	);
}
