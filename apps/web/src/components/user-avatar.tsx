import { cn } from "@team-ticket/ui/lib/utils";

// 没有头像图片，用名字的第一个字代替
export default function UserAvatar({
	name,
	className,
}: {
	name: string;
	className?: string;
}) {
	return (
		<span
			aria-hidden
			className={cn(
				"grid size-8 shrink-0 place-items-center rounded-full bg-accent font-medium text-accent-foreground text-xs",
				className,
			)}
		>
			{Array.from(name.trim())[0]?.toUpperCase()}
		</span>
	);
}
