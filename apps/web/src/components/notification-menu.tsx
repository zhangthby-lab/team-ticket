"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@team-ticket/ui/components/button";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuTrigger,
} from "@team-ticket/ui/components/dropdown-menu";
import { cn } from "@team-ticket/ui/lib/utils";
import { BellIcon } from "lucide-react";
import Link from "next/link";

import { formatRelative } from "@/utils/format";
import { useTRPC } from "@/utils/trpc";

export default function NotificationMenu({
	className,
}: {
	className?: string;
}) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	// 页面在前台时每分钟查一次；切到后台会自动停，切回来马上查
	const { data, isPending } = useQuery(
		trpc.notification.list.queryOptions(undefined, {
			refetchInterval: 60_000,
		}),
	);
	const read = useMutation(
		trpc.notification.read.mutationOptions({
			onSettled: () =>
				queryClient.invalidateQueries(trpc.notification.list.queryFilter()),
		}),
	);
	const items = data?.items ?? [];
	const unread = data?.unread ?? 0;

	// 关上列表时才标成已读，打开期间还能看出哪些是新的
	const onOpenChange = (open: boolean) => {
		if (!open && unread > 0 && items[0]) {
			read.mutate({ before: items[0].createdAt });
		}
	};

	return (
		<DropdownMenu onOpenChange={onOpenChange}>
			<DropdownMenuTrigger
				aria-label={unread > 0 ? `通知，${unread} 条未读` : "通知"}
				render={
					<Button
						className={cn("relative", className)}
						size="icon"
						variant="ghost"
					/>
				}
			>
				<BellIcon />
				{unread > 0 && (
					<span
						aria-hidden
						className="absolute top-0 right-0 min-w-4 rounded-full bg-primary px-1 text-center font-medium text-[10px] text-primary-foreground leading-4 tabular-nums"
					>
						{unread > 99 ? "99+" : unread}
					</span>
				)}
			</DropdownMenuTrigger>
			<DropdownMenuContent className="w-80 max-w-[calc(100vw-1.5rem)]">
				<DropdownMenuGroup>
					<DropdownMenuLabel>通知</DropdownMenuLabel>
					{items.length === 0 && (
						<p className="px-2 pt-1 pb-3 text-muted-foreground text-sm">
							{isPending
								? "正在加载…"
								: "还没有通知。有人接手你建的工单时，会显示在这里。"}
						</p>
					)}
					{items.map((item) => (
						<DropdownMenuItem
							className="items-start gap-2.5 py-2"
							key={item.id}
							onClick={() =>
								// 工单列表可能还是旧的，重新取一次才能看到最新状态
								queryClient.invalidateQueries(
									trpc.ticket.list.queryFilter({ teamId: item.teamId }),
								)
							}
							render={
								<Link href={`/teams/${item.teamId}?ticket=${item.ticketId}`} />
							}
						>
							<span
								className={cn(
									"mt-1.5 size-2 shrink-0 rounded-full",
									!item.readAt && "bg-primary",
								)}
							>
								{!item.readAt && <span className="sr-only">未读</span>}
							</span>
							<span className="min-w-0 flex-1">
								<span className="line-clamp-2 break-words text-sm">
									{item.kind === "ticket_claimed"
										? `${item.actorName ?? "有人"}接手了工单「${item.ticketTitle}」`
										: `工单「${item.ticketTitle}」有新动态`}
								</span>
								<span className="text-muted-foreground text-xs">
									{formatRelative(item.createdAt)}
								</span>
							</span>
						</DropdownMenuItem>
					))}
				</DropdownMenuGroup>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
