"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@team-ticket/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogTitle,
	DialogTrigger,
} from "@team-ticket/ui/components/dialog";
import { Input } from "@team-ticket/ui/components/input";
import { Label } from "@team-ticket/ui/components/label";
import { ChevronRightIcon, PlusIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { toast } from "sonner";

import {
	EmptyState,
	ListSkeleton,
	LoadError,
	Page,
	PageHeader,
} from "@/components/page-parts";
import { formatDate } from "@/utils/format";
import { useTRPC } from "@/utils/trpc";

export default function Dashboard({ userName }: { userName: string }) {
	const trpc = useTRPC();
	const teams = useQuery(trpc.team.list.queryOptions());

	return (
		<Page>
			<PageHeader
				action={<CreateTeam />}
				description={`${userName}，选一个团队开始处理工单。`}
				title="全部团队"
			/>
			{teams.isPending && <ListSkeleton />}
			{teams.isError && (
				<LoadError
					message={teams.error.message}
					onRetry={() => teams.refetch()}
				/>
			)}
			{teams.data?.length === 0 && (
				<EmptyState
					description="创建一个团队，或者把注册邮箱发给别的团队的管理员，让对方添加你。"
					title="你还没有加入任何团队"
				/>
			)}
			<ul className="divide-y overflow-hidden rounded-lg border bg-card empty:hidden">
				{teams.data?.map((team) => (
					<li key={team.id}>
						<Link
							className="flex items-center gap-4 px-4 py-3.5 hover:bg-muted/60"
							href={`/teams/${team.id}`}
						>
							<span className="min-w-0 flex-1">
								<span className="block truncate font-medium">{team.name}</span>
								<span className="mt-0.5 block text-muted-foreground text-sm">
									{formatDate(team.createdAt)}创建
								</span>
							</span>
							<span className="text-muted-foreground text-sm">
								{team.role === "admin" ? "管理员" : "成员"}
							</span>
							<ChevronRightIcon
								aria-hidden
								className="size-4 text-muted-foreground"
							/>
						</Link>
					</li>
				))}
			</ul>
		</Page>
	);
}

function CreateTeam() {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const router = useRouter();
	const [name, setName] = useState("");
	const createTeam = useMutation(
		trpc.team.create.mutationOptions({
			onSuccess: async (team) => {
				await queryClient.invalidateQueries(trpc.team.list.queryFilter());
				router.push(`/teams/${team.id}`);
			},
			onError: (error) => toast.error(error.message),
		}),
	);

	return (
		<Dialog>
			<DialogTrigger render={<Button />}>
				<PlusIcon />
				创建团队
			</DialogTrigger>
			<DialogContent>
				<form
					className="space-y-5 p-5"
					onSubmit={(event) => {
						event.preventDefault();
						createTeam.mutate({ name });
					}}
				>
					<div className="space-y-1.5">
						<DialogTitle>创建团队</DialogTitle>
						<DialogDescription>
							你会成为管理员，创建后可以添加成员。
						</DialogDescription>
					</div>
					<div className="space-y-2">
						<Label htmlFor="team-name">团队名称</Label>
						<Input
							id="team-name"
							maxLength={50}
							onChange={(event) => setName(event.target.value)}
							required
							value={name}
						/>
					</div>
					<div className="flex justify-end gap-2">
						<DialogClose render={<Button type="button" variant="outline" />}>
							取消
						</DialogClose>
						<Button
							disabled={createTeam.isPending || !name.trim()}
							type="submit"
						>
							{createTeam.isPending ? "创建中…" : "创建团队"}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}
