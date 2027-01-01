import { cn } from "@team-ticket/ui/lib/utils";
import { ArrowDownIcon, ArrowUpIcon } from "lucide-react";

import type { Ticket } from "./ticket-status";

type Priority = Ticket["priority"];

const priorities = [
	{ value: "high", label: "高" },
	{ value: "normal", label: "普通" },
	{ value: "low", label: "低" },
] as const satisfies { value: Priority; label: string }[];

export const priorityLabel = (priority: Priority) =>
	priorities.find((item) => item.value === priority)?.label;

// 普通的不标，列表里只突出需要注意的
export function PriorityBadge({ priority }: { priority: Priority }) {
	if (priority === "normal") return null;
	const high = priority === "high";
	const Icon = high ? ArrowUpIcon : ArrowDownIcon;
	return (
		<span
			className={cn(
				"inline-flex shrink-0 items-center gap-0.5 font-medium text-sm",
				high ? "text-destructive" : "text-muted-foreground",
			)}
		>
			<Icon aria-hidden className="size-3.5" />
			<span className="sr-only">优先级</span>
			{priorityLabel(priority)}
		</span>
	);
}

export function PriorityField({
	value,
	onValueChange,
}: {
	value: Priority;
	onValueChange: (value: Priority) => void;
}) {
	return (
		<fieldset>
			<legend className="mb-2 font-medium text-sm">优先级</legend>
			<div className="inline-flex gap-1 rounded-lg border p-1">
				{priorities.map((item) => (
					<label
						className="cursor-pointer rounded-md px-4 py-1 text-muted-foreground text-sm hover:text-foreground has-checked:bg-accent has-checked:font-medium has-checked:text-accent-foreground has-focus-visible:ring-2 has-focus-visible:ring-ring/50"
						key={item.value}
					>
						<input
							checked={value === item.value}
							className="sr-only"
							name="priority"
							onChange={() => onValueChange(item.value)}
							type="radio"
							value={item.value}
						/>
						{item.label}
					</label>
				))}
			</div>
		</fieldset>
	);
}
