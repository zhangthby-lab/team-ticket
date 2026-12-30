"use client";

import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@team-ticket/ui/components/button";
import { Input } from "@team-ticket/ui/components/input";
import { Label } from "@team-ticket/ui/components/label";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

export default function Dashboard({ userName }: { userName: string }) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [name, setName] = useState("");
	const teams = useQuery(trpc.team.list.queryOptions());
	const createTeam = useMutation(
		trpc.team.create.mutationOptions({
			onSuccess: async () => {
				setName("");
				await queryClient.invalidateQueries(trpc.team.list.queryFilter());
			},
			onError: (error) => toast.error(error.message),
		}),
	);

	return (
		<main className="mx-auto w-full max-w-2xl space-y-6 p-6">
			<h1 className="text-2xl font-semibold">{userName}，你的团队</h1>
			<form
				className="space-y-2"
				onSubmit={(event) => {
					event.preventDefault();
					createTeam.mutate({ name });
				}}
			>
				<Label htmlFor="team-name">新团队名称</Label>
				<div className="flex gap-2">
					<Input
						id="team-name"
						maxLength={50}
						onChange={(event) => setName(event.target.value)}
						required
						value={name}
					/>
					<Button disabled={createTeam.isPending || !name.trim()} type="submit">
						{createTeam.isPending ? "创建中…" : "创建团队"}
					</Button>
				</div>
			</form>

			{teams.isPending && <p>加载中…</p>}
			{teams.isError && (
				<p className="text-destructive" role="alert">
					{teams.error.message}
				</p>
			)}
			{teams.data?.length === 0 && (
				<p className="text-muted-foreground">还没有团队，先创建一个吧。</p>
			)}
			<ul className="divide-y border-y empty:hidden">
				{teams.data?.map((team) => (
					<li key={team.id}>
						<Link
							className="flex justify-between py-3 hover:underline"
							href={`/teams/${team.id}`}
						>
							<span>{team.name}</span>
							<span className="text-muted-foreground">
								{team.role === "admin" ? "管理员" : "成员"}
							</span>
						</Link>
					</li>
				))}
			</ul>
		</main>
	);
}
