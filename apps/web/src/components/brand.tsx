import { cn } from "@team-ticket/ui/lib/utils";
import { TicketIcon } from "lucide-react";

export default function Brand({ className }: { className?: string }) {
	return (
		<span className={cn("flex items-center gap-2.5 font-semibold", className)}>
			<span className="grid size-7 place-items-center rounded-md bg-primary text-primary-foreground">
				<TicketIcon aria-hidden className="size-4 -rotate-45" />
			</span>
			团队工单
		</span>
	);
}
