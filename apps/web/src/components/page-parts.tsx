import { Button } from "@team-ticket/ui/components/button";
import { Skeleton } from "@team-ticket/ui/components/skeleton";
import type { ReactNode } from "react";

export function Page({ children }: { children: ReactNode }) {
	return (
		<main className="mx-auto w-full max-w-5xl px-4 py-6 md:px-8 md:py-8">
			{children}
		</main>
	);
}

export function PageHeader({
	title,
	description,
	action,
}: {
	title: string;
	description: string;
	action?: ReactNode;
}) {
	return (
		<header className="mb-6 flex flex-wrap items-end justify-between gap-x-6 gap-y-4">
			<div className="min-w-0">
				<h1 className="break-words font-semibold text-xl tracking-tight">
					{title}
				</h1>
				<p className="mt-1 text-muted-foreground text-sm">{description}</p>
			</div>
			{action}
		</header>
	);
}

export function ListSkeleton() {
	return (
		<div aria-label="加载中" className="space-y-2" role="status">
			{["a", "b", "c", "d"].map((key) => (
				<Skeleton className="h-14 w-full" key={key} />
			))}
		</div>
	);
}

export function LoadError({
	message,
	onRetry,
}: {
	message: string;
	onRetry: () => void;
}) {
	return (
		<div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/30 bg-destructive/5 px-4 py-3">
			<p className="text-destructive text-sm" role="alert">
				{message}
			</p>
			<Button onClick={onRetry} size="sm" variant="outline">
				重试
			</Button>
		</div>
	);
}

export function EmptyState({
	title,
	description,
	action,
}: {
	title: string;
	description: string;
	action?: ReactNode;
}) {
	return (
		<div className="flex flex-col items-center rounded-lg border border-dashed px-6 py-14 text-center">
			<p className="font-medium">{title}</p>
			<p className="mt-1 max-w-sm text-muted-foreground text-sm">
				{description}
			</p>
			{action && <div className="mt-5">{action}</div>}
		</div>
	);
}
