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

import TicketItem from "./ticket-item";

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
			<div className="flex items-center justify-between gap-4">
				<h1 className="text-2xl font-semibold">
					{team.data?.name ?? "加载中…"}
				</h1>
				<nav className="flex shrink-0 gap-4">
					<Link className="underline" href={`/teams/${teamId}/members`}>
						团队成员
					</Link>
					<Link className="underline" href={`/teams/${teamId}/contacts`}>
						联系人
					</Link>
				</nav>
			</div>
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
					<TicketItem key={ticket.id} teamId={teamId} ticket={ticket} />
				))}
			</ul>
		</main>
	);
}
