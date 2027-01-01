"use client";

import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Button } from "@team-ticket/ui/components/button";
import {
	Dialog,
	DialogClose,
	DialogContent,
	DialogTitle,
	DialogTrigger,
} from "@team-ticket/ui/components/dialog";
import { Input } from "@team-ticket/ui/components/input";
import { Label } from "@team-ticket/ui/components/label";
import { Textarea } from "@team-ticket/ui/components/textarea";
import { PlusIcon } from "lucide-react";
import { useState } from "react";
import { toast } from "sonner";

import { useTRPC } from "@/utils/trpc";

import { PriorityField } from "./ticket-priority";
import type { Ticket } from "./ticket-status";

export default function CreateTicket({ teamId }: { teamId: string }) {
	const trpc = useTRPC();
	const queryClient = useQueryClient();
	const [open, setOpen] = useState(false);
	const [title, setTitle] = useState("");
	const [description, setDescription] = useState("");
	const [priority, setPriority] = useState<Ticket["priority"]>("normal");
	const createTicket = useMutation(
		trpc.ticket.create.mutationOptions({
			onSuccess: async () => {
				setOpen(false);
				setTitle("");
				setDescription("");
				setPriority("normal");
				toast.success("工单已创建");
				await queryClient.invalidateQueries(
					trpc.ticket.list.queryFilter({ teamId }),
				);
			},
			onError: (error) => toast.error(error.message),
		}),
	);

	// 不小心关掉弹窗时，已经填的内容还在
	return (
		<Dialog onOpenChange={setOpen} open={open}>
			<DialogTrigger render={<Button />}>
				<PlusIcon />
				新建工单
			</DialogTrigger>
			<DialogContent>
				<form
					className="space-y-5 p-5"
					onSubmit={(event) => {
						event.preventDefault();
						createTicket.mutate({ teamId, title, description, priority });
					}}
				>
					<DialogTitle>新建工单</DialogTitle>
					<div className="space-y-2">
						<Label htmlFor="ticket-title">标题</Label>
						<Input
							id="ticket-title"
							maxLength={200}
							onChange={(event) => setTitle(event.target.value)}
							placeholder="一句话说清楚问题"
							required
							value={title}
						/>
					</div>
					<div className="space-y-2">
						<Label htmlFor="ticket-description">描述（可不填）</Label>
						<Textarea
							id="ticket-description"
							maxLength={5000}
							onChange={(event) => setDescription(event.target.value)}
							placeholder="什么时候出现、怎么重现、影响了谁"
							value={description}
						/>
					</div>
					<PriorityField onValueChange={setPriority} value={priority} />
					<div className="flex justify-end gap-2">
						<DialogClose render={<Button type="button" variant="outline" />}>
							取消
						</DialogClose>
						<Button
							disabled={createTicket.isPending || !title.trim()}
							type="submit"
						>
							{createTicket.isPending ? "创建中…" : "新建工单"}
						</Button>
					</div>
				</form>
			</DialogContent>
		</Dialog>
	);
}
