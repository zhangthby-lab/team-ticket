"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@team-ticket/ui/components/button";
import { Input } from "@team-ticket/ui/components/input";
import { Label } from "@team-ticket/ui/components/label";
import Image from "next/image";
import Link from "next/link";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

export default function Contacts({ teamId }: { teamId: string }) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [input, setInput] = useState("");
	// 点“搜索”才更新 keyword。边输入边搜会很快用完 GitHub 的调用次数。
	const [keyword, setKeyword] = useState("");
	const contacts = useQuery(trpc.contact.list.queryOptions({ teamId }));
	const search = useQuery(
		trpc.contact.search.queryOptions(
			{ teamId, keyword },
			{
				enabled: keyword !== "",
				staleTime: 5 * 60 * 1000,
				// 被限流时自动重试只会更糟，让用户自己决定要不要再试
				retry: false,
				refetchOnWindowFocus: false,
			},
		),
	);

	const refresh = () =>
		queryClient.invalidateQueries(trpc.contact.list.queryFilter({ teamId }));
	const onError = (error: { message: string }) => toast.error(error.message);
	const add = useMutation(
		trpc.contact.add.mutationOptions({ onError, onSettled: refresh }),
	);
	const remove = useMutation(
		trpc.contact.remove.mutationOptions({ onError, onSettled: refresh }),
	);
	const added = new Set(contacts.data?.map((contact) => contact.githubId));

	return (
		<main className="mx-auto w-full max-w-2xl space-y-6 p-6">
			<Link
				className="text-muted-foreground hover:underline"
				href={`/teams/${teamId}`}
			>
				← 工单
			</Link>
			<h1 className="text-2xl font-semibold">团队联系人</h1>

			<form
				className="space-y-2"
				onSubmit={(event) => {
					event.preventDefault();
					setKeyword(input.trim());
				}}
			>
				<Label htmlFor="github-keyword">搜索 GitHub 用户</Label>
				<div className="flex gap-2">
					<Input
						id="github-keyword"
						maxLength={50}
						onChange={(event) => setInput(event.target.value)}
						required
						value={input}
					/>
					<Button disabled={search.isFetching || !input.trim()} type="submit">
						{search.isFetching ? "搜索中…" : "搜索"}
					</Button>
				</div>
			</form>

			{search.isError && (
				<div className="flex flex-wrap items-center gap-3">
					<p className="text-destructive" role="alert">
						{search.error.message}
					</p>
					<Button onClick={() => search.refetch()} size="sm" variant="outline">
						重试
					</Button>
				</div>
			)}
			{search.data?.length === 0 && (
				<p className="text-muted-foreground">没有找到用户。</p>
			)}
			<ul className="divide-y border-y empty:hidden">
				{search.data?.map((user) => (
					<UserRow key={user.githubId} user={user}>
						<Button
							disabled={add.isPending || added.has(user.githubId)}
							onClick={() => add.mutate({ teamId, login: user.login })}
							size="sm"
						>
							{added.has(user.githubId) ? "已添加" : "添加"}
						</Button>
					</UserRow>
				))}
			</ul>

			<h2 className="text-lg font-semibold">已添加</h2>
			{contacts.isPending && <p>加载中…</p>}
			{contacts.isError && (
				<p className="text-destructive" role="alert">
					{contacts.error.message}
				</p>
			)}
			{contacts.data?.length === 0 && (
				<p className="text-muted-foreground">还没有联系人。</p>
			)}
			<ul className="divide-y border-y empty:hidden">
				{contacts.data?.map((contact) => (
					<UserRow key={contact.id} user={contact}>
						<Button
							disabled={remove.isPending}
							onClick={() => {
								if (window.confirm(`确定删除 ${contact.login}？`)) {
									remove.mutate({ teamId, contactId: contact.id });
								}
							}}
							size="sm"
							variant="outline"
						>
							删除
						</Button>
					</UserRow>
				))}
			</ul>
		</main>
	);
}

function UserRow({
	user,
	children,
}: {
	user: { login: string; name: string | null; avatarUrl: string | null };
	children: ReactNode;
}) {
	return (
		<li className="flex items-center gap-3 py-3">
			{user.avatarUrl && (
				<Image
					alt=""
					className="rounded-full"
					height={40}
					src={user.avatarUrl}
					unoptimized
					width={40}
				/>
			)}
			<div className="min-w-0 flex-1">
				<a
					className="font-medium break-words hover:underline"
					href={`https://github.com/${user.login}`}
					rel="noreferrer"
					target="_blank"
				>
					{user.login}
				</a>
				{user.name && (
					<p className="text-muted-foreground text-sm break-words">
						{user.name}
					</p>
				)}
			</div>
			{children}
		</li>
	);
}
