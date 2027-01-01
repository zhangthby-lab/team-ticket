"use client";

import { useQuery } from "@tanstack/react-query";
import { Button } from "@team-ticket/ui/components/button";
import { Dialog, DialogContent } from "@team-ticket/ui/components/dialog";
import { cn } from "@team-ticket/ui/lib/utils";
import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

import {
	EmptyState,
	ListSkeleton,
	LoadError,
	Page,
	PageHeader,
} from "@/components/page-parts";
import UserAvatar from "@/components/user-avatar";
import { formatRelative } from "@/utils/format";
import { useTRPC } from "@/utils/trpc";

import ClaimButton from "./claim-button";
import CreateTicket from "./create-ticket";
import TicketDetail from "./ticket-detail";
import { PriorityBadge } from "./ticket-priority";
import { statuses, type Ticket, TicketStatus } from "./ticket-status";

const filters = [
	{ value: "all", label: "全部" },
	{ value: "open", label: statuses.open.label },
	{ value: "in_progress", label: statuses.in_progress.label },
	{ value: "closed", label: statuses.closed.label },
] as const;

export default function Tickets({ teamId }: { teamId: string }) {
	const trpc = useTRPC();
	const [filter, setFilter] =
		useState<(typeof filters)[number]["value"]>("all");
	// 关闭时不清空 selectedId，否则抽屉滑出的过程中内容会先消失
	const [selectedId, setSelectedId] = useState<string>();
	const [detailOpen, setDetailOpen] = useState(false);
	// 从通知点进来时，网址带 ?ticket=…。打开详情后就去掉它，再点同一条通知还能打开
	const pathname = usePathname();
	const linkedId = useSearchParams().get("ticket");
	useEffect(() => {
		if (!linkedId) return;
		setSelectedId(linkedId);
		setDetailOpen(true);
		window.history.replaceState(null, "", pathname);
	}, [linkedId, pathname]);
	const team = useQuery(trpc.team.get.queryOptions({ teamId }));
	const tickets = useQuery(trpc.ticket.list.queryOptions({ teamId }));

	if (team.isError) {
		return (
			<Page>
				<EmptyState
					action={
						<Button nativeButton={false} render={<Link href="/dashboard" />}>
							返回全部团队
						</Button>
					}
					description={team.error.message}
					title="打不开这个团队"
				/>
			</Page>
		);
	}

	const all = tickets.data ?? [];
	const byFilter = (value: (typeof filters)[number]["value"]) =>
		value === "all" ? all : all.filter((ticket) => ticket.status === value);
	const visible = byFilter(filter);
	const selected = all.find((ticket) => ticket.id === selectedId);

	return (
		<Page>
			<PageHeader
				action={<CreateTicket teamId={teamId} />}
				description={
					all.length === 100
						? "只显示最近创建的 100 张工单。"
						: "没人接的工单可以直接抢。"
				}
				title={team.data?.name ?? "工单"}
			/>

			{tickets.isPending && <ListSkeleton />}
			{tickets.isError && (
				<LoadError
					message={tickets.error.message}
					onRetry={() => tickets.refetch()}
				/>
			)}
			{tickets.isSuccess && all.length === 0 && (
				<EmptyState
					description="点右上角的“新建工单”，记下第一个要处理的问题。"
					title="还没有工单"
				/>
			)}

			{all.length > 0 && (
				<>
					<fieldset className="mb-3 flex gap-1 overflow-x-auto">
						<legend className="sr-only">按状态筛选</legend>
						{filters.map(({ value, label }) => (
							<button
								aria-pressed={filter === value}
								className={cn(
									"shrink-0 rounded-md px-3 py-1.5 text-muted-foreground text-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring/50",
									filter === value &&
										"bg-accent font-medium text-accent-foreground",
								)}
								key={value}
								onClick={() => setFilter(value)}
								type="button"
							>
								{label}
								<span className="ml-1.5 tabular-nums opacity-70">
									{byFilter(value).length}
								</span>
							</button>
						))}
					</fieldset>
					{visible.length === 0 ? (
						<EmptyState
							description="换一个状态看看。"
							title={`没有${filters.find((item) => item.value === filter)?.label}的工单`}
						/>
					) : (
						<ul className="divide-y overflow-hidden rounded-lg border bg-card">
							{visible.map((ticket) => (
								<TicketRow
									key={ticket.id}
									onOpen={() => {
										setSelectedId(ticket.id);
										setDetailOpen(true);
									}}
									teamId={teamId}
									ticket={ticket}
								/>
							))}
						</ul>
					)}
				</>
			)}

			<Dialog
				onOpenChange={setDetailOpen}
				open={detailOpen && selected !== undefined}
			>
				<DialogContent side="right">
					{selected && (
						<TicketDetail key={selected.id} teamId={teamId} ticket={selected} />
					)}
				</DialogContent>
			</Dialog>
		</Page>
	);
}

function TicketRow({
	teamId,
	ticket,
	onOpen,
}: {
	teamId: string;
	ticket: Ticket;
	onOpen: () => void;
}) {
	const closed = ticket.status === "closed";
	return (
		<li className="relative grid grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2 px-4 py-3 hover:bg-muted/60 md:grid-cols-[5rem_1fr_8rem_5.5rem]">
			<div className="order-1 flex gap-3 md:order-none">
				<TicketStatus status={ticket.status} />
				<span className="flex md:hidden">
					<PriorityBadge priority={ticket.priority} />
				</span>
			</div>
			<div className="order-3 col-span-2 min-w-0 md:order-none md:col-span-1">
				{/* after 铺满整行，点哪里都能打开详情 */}
				<div className="flex items-center gap-2">
					<button
						className={cn(
							"min-w-0 text-left font-medium outline-none after:absolute after:inset-0 focus-visible:after:ring-2 focus-visible:after:ring-ring/60 focus-visible:after:ring-inset md:truncate",
							closed && "font-normal text-muted-foreground",
						)}
						onClick={onOpen}
						type="button"
					>
						{ticket.title}
					</button>
					<span className="hidden md:flex">
						<PriorityBadge priority={ticket.priority} />
					</span>
				</div>
				{ticket.description && (
					<p className="mt-0.5 truncate text-muted-foreground text-sm">
						{ticket.description}
					</p>
				)}
			</div>
			<div className="order-4 min-w-0 md:order-none">
				{ticket.assigneeName ? (
					<span className="flex items-center gap-2 text-sm">
						<UserAvatar className="size-6" name={ticket.assigneeName} />
						<span className="truncate">{ticket.assigneeName}</span>
					</span>
				) : closed ? (
					<span className="text-muted-foreground text-sm">没有负责人</span>
				) : (
					// 盖在整行按钮的上面，点它是抢单，不是打开详情
					<ClaimButton
						className="relative z-10"
						size="sm"
						teamId={teamId}
						ticket={ticket}
						variant="outline"
					/>
				)}
			</div>
			<time
				className="order-2 text-right text-muted-foreground text-sm md:order-none"
				dateTime={ticket.createdAt}
			>
				{formatRelative(ticket.createdAt)}
			</time>
		</li>
	);
}
