"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@team-ticket/ui/components/button";
import { Input } from "@team-ticket/ui/components/input";
import { Label } from "@team-ticket/ui/components/label";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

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
	const [email, setEmail] = useState("");
	const members = useQuery(trpc.member.list.queryOptions({ teamId }));
	// 只用来决定显示哪些按钮，真正的权限检查在 Go 里
	const isAdmin =
		members.data?.find((member) => member.userId === myId)?.role === "admin";

	const refresh = () =>
		queryClient.invalidateQueries(trpc.member.list.queryFilter({ teamId }));
	const onError = (error: { message: string }) => toast.error(error.message);
	const add = useMutation(
		trpc.member.add.mutationOptions({
			onSuccess: () => {
				setEmail("");
				return refresh();
			},
			onError,
		}),
	);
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

	return (
		<main className="mx-auto w-full max-w-2xl space-y-6 p-6">
			<Link
				className="text-muted-foreground hover:underline"
				href={`/teams/${teamId}`}
			>
				← 工单
			</Link>
			<h1 className="text-2xl font-semibold">团队成员</h1>

			{isAdmin && (
				<form
					className="space-y-2"
					onSubmit={(event) => {
						event.preventDefault();
						add.mutate({ teamId, email });
					}}
				>
					<Label htmlFor="member-email">添加成员（对方要先注册）</Label>
					<div className="flex gap-2">
						<Input
							id="member-email"
							onChange={(event) => setEmail(event.target.value)}
							placeholder="对方的注册邮箱"
							required
							type="email"
							value={email}
						/>
						<Button disabled={add.isPending} type="submit">
							{add.isPending ? "添加中…" : "添加"}
						</Button>
					</div>
				</form>
			)}

			{members.isPending && <p>加载中…</p>}
			{members.isError && (
				<p className="text-destructive" role="alert">
					{members.error.message}
				</p>
			)}
			<ul className="divide-y border-y empty:hidden">
				{members.data?.map((member) => {
					const isMe = member.userId === myId;
					return (
						<li
							className="flex flex-wrap items-center justify-between gap-3 py-3"
							key={member.userId}
						>
							<div className="min-w-0">
								<p className="font-medium break-words">
									{member.name}
									{isMe && "（我）"}
								</p>
								<p className="text-muted-foreground text-sm break-all">
									{member.email} ·{" "}
									{member.role === "admin" ? "管理员" : "普通成员"}
								</p>
							</div>
							<div className="flex gap-2">
								{isAdmin && (
									<Button
										disabled={pending}
										onClick={() =>
											updateRole.mutate({
												teamId,
												userId: member.userId,
												role: member.role === "admin" ? "member" : "admin",
											})
										}
										size="sm"
										variant="outline"
									>
										{member.role === "admin" ? "设为普通成员" : "设为管理员"}
									</Button>
								)}
								{(isAdmin || isMe) && (
									<Button
										disabled={pending}
										onClick={() => {
											const question = isMe
												? "确定退出这个团队？"
												: `确定移除 ${member.name}？`;
											if (window.confirm(question)) {
												remove.mutate({ teamId, userId: member.userId });
											}
										}}
										size="sm"
										variant="outline"
									>
										{isMe ? "退出" : "移除"}
									</Button>
								)}
							</div>
						</li>
					);
				})}
			</ul>
		</main>
	);
}
