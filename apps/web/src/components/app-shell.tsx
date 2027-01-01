"use client";

import { useQuery } from "@tanstack/react-query";
import { Button } from "@team-ticket/ui/components/button";
import {
	Dialog,
	DialogContent,
	DialogTitle,
	DialogTrigger,
} from "@team-ticket/ui/components/dialog";
import { Skeleton } from "@team-ticket/ui/components/skeleton";
import { cn } from "@team-ticket/ui/lib/utils";
import {
	ContactIcon,
	InboxIcon,
	LayoutGridIcon,
	type LucideIcon,
	MenuIcon,
	UsersIcon,
} from "lucide-react";
import type { Route } from "next";
import Link from "next/link";
import { useParams, usePathname } from "next/navigation";
import { type ReactNode, useState } from "react";

import { useTRPC } from "@/utils/trpc";

import Brand from "./brand";
import NotificationMenu from "./notification-menu";
import UserMenu from "./user-menu";

export default function AppShell({ children }: { children: ReactNode }) {
	const [open, setOpen] = useState(false);

	return (
		<div className="md:grid md:h-svh md:grid-cols-[15rem_1fr]">
			<aside className="hidden min-h-0 border-sidebar-border border-r bg-sidebar text-sidebar-foreground md:block">
				<Sidebar />
			</aside>

			<header className="sticky top-0 z-40 flex h-14 items-center gap-2 border-b bg-background px-3 md:hidden">
				<Dialog onOpenChange={setOpen} open={open}>
					<DialogTrigger
						aria-label="打开菜单"
						render={<Button size="icon" variant="ghost" />}
					>
						<MenuIcon />
					</DialogTrigger>
					<DialogContent
						className="bg-sidebar text-sidebar-foreground"
						side="left"
					>
						<DialogTitle className="sr-only">菜单</DialogTitle>
						<Sidebar onNavigate={() => setOpen(false)} />
					</DialogContent>
				</Dialog>
				<Brand className="text-sm" />
				<NotificationMenu className="ml-auto" />
			</header>

			<div className="min-w-0 md:overflow-y-auto">{children}</div>
		</div>
	);
}

function Sidebar({ onNavigate }: { onNavigate?: () => void }) {
	const trpc = useTRPC();
	const teams = useQuery(trpc.team.list.queryOptions());
	const { teamId } = useParams<{ teamId?: string }>();

	return (
		<div className="flex h-full flex-col">
			<div className="flex items-center justify-between px-2 pt-3 pb-4">
				<Link className="px-2 py-1" href="/dashboard" onClick={onNavigate}>
					<Brand className="text-sm" />
				</Link>
				{/* 手机上铃铛在顶栏，菜单里不再重复 */}
				<NotificationMenu className="hidden md:inline-flex" />
			</div>
			<nav
				aria-label="主导航"
				className="min-h-0 flex-1 space-y-5 overflow-y-auto px-2 pb-4"
			>
				<NavLink
					href="/dashboard"
					icon={LayoutGridIcon}
					label="全部团队"
					onNavigate={onNavigate}
				/>
				<div>
					<p className="px-2.5 pb-1.5 text-muted-foreground text-xs">
						我的团队
					</p>
					{teams.isPending && (
						<div className="space-y-1.5 px-2.5">
							<Skeleton className="h-7" />
							<Skeleton className="h-7" />
						</div>
					)}
					<ul className="space-y-0.5">
						{teams.data?.map((team) => (
							<li key={team.id}>
								<Link
									className={cn(
										"block truncate rounded-md px-2.5 py-1.5 text-sm hover:bg-sidebar-accent/60",
										team.id === teamId && "font-medium",
									)}
									href={`/teams/${team.id}`}
									onClick={onNavigate}
									title={team.name}
								>
									{team.name}
								</Link>
								{team.id === teamId && (
									<div className="mt-0.5 mb-2 ml-3 space-y-0.5 border-sidebar-border border-l pl-2">
										<NavLink
											href={`/teams/${team.id}`}
											icon={InboxIcon}
											label="工单"
											onNavigate={onNavigate}
										/>
										<NavLink
											href={`/teams/${team.id}/members`}
											icon={UsersIcon}
											label="成员"
											onNavigate={onNavigate}
										/>
										<NavLink
											href={`/teams/${team.id}/contacts`}
											icon={ContactIcon}
											label="联系人"
											onNavigate={onNavigate}
										/>
									</div>
								)}
							</li>
						))}
					</ul>
				</div>
			</nav>
			<div className="border-sidebar-border border-t p-2">
				<UserMenu />
			</div>
		</div>
	);
}

function NavLink<T extends string>({
	href,
	icon: Icon,
	label,
	onNavigate,
}: {
	href: Route<T>;
	icon: LucideIcon;
	label: string;
	onNavigate?: () => void;
}) {
	const active = usePathname() === href;
	return (
		<Link
			aria-current={active ? "page" : undefined}
			className={cn(
				"flex items-center gap-2.5 rounded-md px-2.5 py-1.5 text-sm hover:bg-sidebar-accent/60",
				active &&
					"bg-sidebar-accent font-medium text-sidebar-accent-foreground hover:bg-sidebar-accent",
			)}
			href={href}
			onClick={onNavigate}
		>
			<Icon
				aria-hidden
				className={cn(
					"size-4 text-muted-foreground",
					active && "text-sidebar-primary",
				)}
			/>
			{label}
		</Link>
	);
}
