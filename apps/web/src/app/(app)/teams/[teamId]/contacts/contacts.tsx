"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@team-ticket/ui/components/button";
import { ConfirmDialog } from "@team-ticket/ui/components/confirm-dialog";
import { Input } from "@team-ticket/ui/components/input";
import { Label } from "@team-ticket/ui/components/label";
import { SearchIcon } from "lucide-react";
import Image from "next/image";
import { type ReactNode, useState } from "react";
import { toast } from "sonner";

import {
	EmptyState,
	ListSkeleton,
	LoadError,
	Page,
	PageHeader,
} from "@/components/page-parts";
import UserAvatar from "@/components/user-avatar";
import { useTRPC } from "@/utils/trpc";

export default function Contacts({ teamId }: { teamId: string }) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [input, setInput] = useState("");
	// 点“搜索”才更新 keyword。边输入边搜会很快用完 GitHub 的调用次数。
	const [keyword, setKeyword] = useState("");
	const [removing, setRemoving] = useState<{ id: string; login: string }>();
	const [confirming, setConfirming] = useState(false);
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
		<Page>
			<PageHeader
				description="从 GitHub 找到要联系的人，加进来后全队都能看到。"
				title="联系人"
			/>
			<form
				className="space-y-2"
				onSubmit={(event) => {
					event.preventDefault();
					setKeyword(input.trim());
				}}
			>
				<Label htmlFor="github-keyword">搜索 GitHub 用户</Label>
				<div className="flex max-w-lg gap-2">
					<div className="relative flex-1">
						<SearchIcon
							aria-hidden
							className="pointer-events-none absolute top-2.5 left-3 size-4 text-muted-foreground"
						/>
						<Input
							className="pl-9"
							id="github-keyword"
							maxLength={50}
							onChange={(event) => setInput(event.target.value)}
							placeholder="用户名或名字"
							required
							type="search"
							value={input}
						/>
					</div>
					<Button disabled={search.isFetching || !input.trim()} type="submit">
						{search.isFetching ? "搜索中…" : "搜索"}
					</Button>
				</div>
			</form>

			{keyword && (
				<section aria-live="polite" className="mt-6">
					<SectionTitle>“{keyword}”的搜索结果</SectionTitle>
					{search.isLoading && <ListSkeleton />}
					{search.isError && (
						<LoadError
							message={search.error.message}
							onRetry={() => search.refetch()}
						/>
					)}
					{search.data?.length === 0 && (
						<EmptyState
							description="检查拼写，或者换成对方的 GitHub 用户名。"
							title="没有找到用户"
						/>
					)}
					<UserList>
						{search.data?.map((user) => (
							<UserRow key={user.githubId} user={user}>
								<Button
									disabled={add.isPending || added.has(user.githubId)}
									onClick={() => add.mutate({ teamId, login: user.login })}
									size="sm"
									variant="outline"
								>
									{added.has(user.githubId) ? "已添加" : "添加"}
								</Button>
							</UserRow>
						))}
					</UserList>
				</section>
			)}

			<section className="mt-8">
				<SectionTitle>
					团队联系人
					{contacts.data && (
						<span className="ml-1.5 font-normal text-muted-foreground tabular-nums">
							{contacts.data.length}
						</span>
					)}
				</SectionTitle>
				{contacts.isPending && <ListSkeleton />}
				{contacts.isError && (
					<LoadError
						message={contacts.error.message}
						onRetry={() => contacts.refetch()}
					/>
				)}
				{contacts.data?.length === 0 && (
					<EmptyState
						description="在上面搜索 GitHub 用户，点“添加”就会出现在这里。"
						title="还没有联系人"
					/>
				)}
				<UserList>
					{contacts.data?.map((contact) => (
						<UserRow key={contact.id} user={contact}>
							<Button
								disabled={remove.isPending}
								onClick={() => {
									setRemoving(contact);
									setConfirming(true);
								}}
								size="sm"
								variant="ghost"
							>
								删除
							</Button>
						</UserRow>
					))}
				</UserList>
			</section>
			<ConfirmDialog
				confirmLabel="删除联系人"
				description="全队都会看不到这个联系人，之后可以重新搜索添加。"
				onConfirm={() => {
					if (removing) remove.mutate({ teamId, contactId: removing.id });
				}}
				onOpenChange={setConfirming}
				open={confirming}
				title={`删除 ${removing?.login ?? ""}？`}
			/>
		</Page>
	);
}

function SectionTitle({ children }: { children: ReactNode }) {
	return <h2 className="mb-3 font-medium text-sm">{children}</h2>;
}

function UserList({ children }: { children: ReactNode }) {
	return (
		<ul className="divide-y overflow-hidden rounded-lg border bg-card empty:hidden">
			{children}
		</ul>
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
		<li className="flex items-center gap-3 px-4 py-3">
			{user.avatarUrl ? (
				<Image
					alt=""
					className="size-9 shrink-0 rounded-full bg-muted"
					height={36}
					src={user.avatarUrl}
					unoptimized
					width={36}
				/>
			) : (
				<UserAvatar className="size-9" name={user.login} />
			)}
			<div className="min-w-0 flex-1">
				<a
					className="block truncate font-medium hover:underline"
					href={`https://github.com/${user.login}`}
					rel="noreferrer"
					target="_blank"
				>
					{user.name ?? user.login}
				</a>
				{user.name && (
					<p className="truncate text-muted-foreground text-sm">{user.login}</p>
				)}
			</div>
			{children}
		</li>
	);
}
