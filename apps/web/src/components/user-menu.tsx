"use client";

import { useQueryClient } from "@tanstack/react-query";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuGroup,
	DropdownMenuItem,
	DropdownMenuLabel,
	DropdownMenuRadioGroup,
	DropdownMenuRadioItem,
	DropdownMenuSeparator,
	DropdownMenuTrigger,
} from "@team-ticket/ui/components/dropdown-menu";
import { Skeleton } from "@team-ticket/ui/components/skeleton";
import { ChevronsUpDownIcon, LogOutIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { toast } from "sonner";

import { authClient } from "@/lib/auth-client";

import UserAvatar from "./user-avatar";

export default function UserMenu() {
	const router = useRouter();
	const queryClient = useQueryClient();
	const { theme, setTheme } = useTheme();
	const { data: session } = authClient.useSession();

	if (!session) {
		return <Skeleton className="h-12" />;
	}

	const signOut = () =>
		authClient.signOut({
			fetchOptions: {
				onSuccess: () => {
					// 清掉缓存，换账号登录时不会闪出上一个人的数据
					queryClient.clear();
					router.push("/login");
				},
				onError: () => {
					toast.error("退出失败，请重试");
				},
			},
		});

	return (
		<DropdownMenu>
			<DropdownMenuTrigger className="flex w-full items-center gap-2.5 rounded-md px-2 py-1.5 text-left outline-none hover:bg-sidebar-accent/60 focus-visible:ring-2 focus-visible:ring-ring/50 aria-expanded:bg-sidebar-accent">
				<UserAvatar name={session.user.name} />
				<span className="min-w-0 flex-1">
					<span className="block truncate font-medium text-sm">
						{session.user.name}
					</span>
					<span className="block truncate text-muted-foreground text-xs">
						{session.user.email}
					</span>
				</span>
				<ChevronsUpDownIcon
					aria-hidden
					className="size-4 shrink-0 text-muted-foreground"
				/>
			</DropdownMenuTrigger>
			<DropdownMenuContent side="top">
				<DropdownMenuGroup>
					<DropdownMenuLabel>外观</DropdownMenuLabel>
					<DropdownMenuRadioGroup onValueChange={setTheme} value={theme}>
						<DropdownMenuRadioItem value="light">浅色</DropdownMenuRadioItem>
						<DropdownMenuRadioItem value="dark">深色</DropdownMenuRadioItem>
						<DropdownMenuRadioItem value="system">
							跟随系统
						</DropdownMenuRadioItem>
					</DropdownMenuRadioGroup>
				</DropdownMenuGroup>
				<DropdownMenuSeparator />
				<DropdownMenuItem onClick={signOut}>
					<LogOutIcon />
					退出登录
				</DropdownMenuItem>
			</DropdownMenuContent>
		</DropdownMenu>
	);
}
