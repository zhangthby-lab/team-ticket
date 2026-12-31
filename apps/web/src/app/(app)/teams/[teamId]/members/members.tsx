"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@team-ticket/ui/components/button";
import { ConfirmDialog } from "@team-ticket/ui/components/confirm-dialog";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogTitle,
	DialogTrigger,
} from "@team-ticket/ui/components/dialog";
import {
	DropdownMenu,
	DropdownMenuContent,
	DropdownMenuItem,
	DropdownMenuTrigger,
} from "@team-ticket/ui/components/dropdown-menu";
import { Input } from "@team-ticket/ui/components/input";
import { Label } from "@team-ticket/ui/components/label";
import { EllipsisIcon, PlusIcon } from "lucide-react";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import {
	ListSkeleton,
	LoadError,
	Page,
	PageHeader,
} from "@/components/page-parts";
import UserAvatar from "@/components/user-avatar";
import { useTRPC } from "@/utils/trpc";

export default function Members({
	teamId,
	myId,
}: {
	teamId: string;
	myId: string;
}) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const router = useRouter();
	const [removing, setRemoving] = useState<{ userId: string; name: string }>();
	const [confirming, setConfirming] = useState(false);
	const members = useQuery(trpc.member.list.queryOptions({ teamId }));
	// 只用来决定显示哪些按钮，真正的权限检查在 Go 里
	const isAdmin =
		members.data?.find((member) => member.userId === myId)?.role === "admin";

	const refresh = () =>
		queryClient.invalidateQueries(trpc.member.list.queryFilter({ teamId }));
	const onError = (error: { message: string }) => toast.error(error.message);
	const updateRole = useMutation(
		trpc.member.updateRole.mutationOptions({ onError, onSettled: refresh }),
	);
	const remove = useMutation(
		trpc.member.remove.mutationOptions({
			onSuccess: async (_, { userId }) => {
				if (userId === myId) {
					// 自己退出后就看不到这个团队了，回到团队列表
					await queryClient.invalidateQueries(trpc.team.list.queryFilter());
					router.push("/dashboard");
					return;
				}
				await refresh();
			},
			onError,
		}),
	);
	const pending = updateRole.isPending || remove.isPending;
	const leaving = removing?.userId === myId;

	return (
		<Page>
			<PageHeader
				action={isAdmin && <AddMember teamId={teamId} />}
				description={
					isAdmin
						? "管理员可以添加、移除成员，也可以设置其他管理员。"
						: "只有管理员能添加或移除成员。"
				}
				title="成员"
			/>
			{members.isPending && <ListSkeleton />}
			{members.isError && (
				<LoadError
					message={members.error.message}
					onRetry={() => members.refetch()}
				/>
			)}
			<ul className="divide-y overflow-hidden rounded-lg border bg-card empty:hidden">
				{members.data?.map((member) => {
					const isMe = member.userId === myId;
					return (
						<li
							className="flex items-center gap-3 px-4 py-3"
							key={member.userId}
						>
							<UserAvatar name={member.name} />
							<div className="min-w-0 flex-1">
								<p className="truncate font-medium">
									{member.name}
									{isMe && (
										<span className="ml-1.5 font-normal text-muted-foreground text-sm">
											我
										</span>
									)}
								</p>
								<p className="truncate text-muted-foreground text-sm">
									{member.email}
								</p>
							</div>
							<span className="shrink-0 text-muted-foreground text-sm">
								{member.role === "admin" ? "管理员" : "成员"}
							</span>
							{isAdmin || isMe ? (
								<DropdownMenu>
									<DropdownMenuTrigger
										aria-label={`管理 ${member.name}`}
										disabled={pending}
										render={<Button size="icon-sm" variant="ghost" />}
									>
										<EllipsisIcon />
									</DropdownMenuTrigger>
									<DropdownMenuContent align="end" className="w-36">
										{isAdmin && (
											<DropdownMenuItem
												onClick={() =>
													updateRole.mutate({
														teamId,
														userId: member.userId,
														role: member.role === "admin" ? "member" : "admin",
													})
												}
											>
												{member.role === "admin"
													? "设为普通成员"
													: "设为管理员"}
											</DropdownMenuItem>
										)}
										<DropdownMenuItem
											onClick={() => {
												setRemoving(member);
												setConfirming(true);
											}}
											variant="destructive"
										>
											{isMe ? "退出团队" : "移除成员"}
										</DropdownMenuItem>
									</DropdownMenuContent>
								</DropdownMenu>
							) : (
								<span className="size-8" />
							)}
						</li>
					);
				})}
			</ul>
			<ConfirmDialog
				confirmLabel={leaving ? "退出团队" : "移除成员"}
				description={
					leaving
						? "退出后看不到这个团队的工单，要管理员重新添加才能回来。"
						: "对方会立刻看不到这个团队的工单，之后可以重新添加。"
				}
				onConfirm={() => {
					if (removing) remove.mutate({ teamId, userId: removing.userId });
				}}
				onOpenChange={setConfirming}
				open={confirming}
				title={leaving ? "退出这个团队？" : `移除 ${removing?.name ?? ""}？`}
			/>
		</Page>
	);
}

function AddMember({ teamId }: { teamId: string }) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [open, setOpen] = useState(false);
	const [email, setEmail] = useState("");
	const add = useMutation(
		trpc.member.add.mutationOptions({
			onSuccess: async () => {
				setOpen(false);
				setEmail("");
				toast.success("成员已添加");
				await queryClient.invalidateQueries(
					trpc.member.list.queryFilter({ teamId }),
				);
			},
			onError: (error) => toast.error(error.message),
		}),
	);

	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={<Button />}>
				<PlusIcon />
				添加成员
			</DialogTrigger>
			<DialogContent>
				<form
					className="space-y-5 p-5"
					onSubmit={(event) => {
						event.preventDefault();
						add.mutate({ teamId, email });
					}}
				>
					<div className="space-y-1.5">
						<DialogTitle>添加成员</DialogTitle>
						<DialogDescription>
							对方要先注册账号，再用注册邮箱添加。
						</DialogDescription>
					</div>
					<div className="space-y-2">
						<Label htmlFor="member-email">注册邮箱</Label>
						<Input
							id="member-email"
							onChange={(event) => setEmail(event.target.value)}
							required
							type="email"
							value={email}
						/>
					</div>
					<div className="flex justify-end gap-2">
						<DialogClose render={<Button type="button" variant="outline" />}>
							取消
						</DialogClose>
						<Button disabled={add.isPending} type="submit">
							{add.isPending ? "添加中…" : "添加成员"}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}
