"use client";

import { Dialog as DialogPrimitive } from "@base-ui/react/dialog";
import { cn } from "@team-ticket/ui/lib/utils";
import { XIcon } from "lucide-react";

import { Button } from "./button";

const Dialog = DialogPrimitive.Root;
const DialogTrigger = DialogPrimitive.Trigger;
const DialogClose = DialogPrimitive.Close;

const placements = {
	center:
		"top-1/2 left-1/2 max-h-[calc(100svh-2rem)] w-[calc(100vw-2rem)] max-w-lg -translate-x-1/2 -translate-y-1/2 rounded-xl data-closed:zoom-out-95 data-open:zoom-in-95",
	left: "inset-y-0 left-0 w-72 max-w-[85vw] border-r data-closed:slide-out-to-left data-open:slide-in-from-left",
	right:
		"inset-y-0 right-0 w-full max-w-lg border-l data-closed:slide-out-to-right data-open:slide-in-from-right",
};

// side 决定从哪里出现：center 是弹窗，left / right 是侧边抽屉
function DialogContent({
	side = "center",
	className,
	children,
	...props
}: DialogPrimitive.Popup.Props & { side?: keyof typeof placements }) {
	return (
		<DialogPrimitive.Portal>
			<DialogPrimitive.Backdrop className="fixed inset-0 z-50 bg-black/40 duration-200 data-closed:animate-out data-closed:fade-out-0 data-open:animate-in data-open:fade-in-0" />
			<DialogPrimitive.Popup
				className={cn(
					"fixed z-50 flex flex-col overflow-y-auto bg-popover text-popover-foreground text-sm shadow-xl outline-none duration-200 data-closed:animate-out data-closed:fade-out-0 data-open:animate-in data-open:fade-in-0 motion-reduce:animate-none",
					placements[side],
					className,
				)}
				data-slot="dialog-content"
				{...props}
			>
				{children}
				<DialogPrimitive.Close
					aria-label="关闭窗口"
					className="absolute top-3.5 right-3.5"
					render={<Button size="icon-sm" variant="ghost" />}
				>
					<XIcon />
				</DialogPrimitive.Close>
			</DialogPrimitive.Popup>
		</DialogPrimitive.Portal>
	);
}

function DialogTitle({ className, ...props }: DialogPrimitive.Title.Props) {
	return (
		<DialogPrimitive.Title
			className={cn("font-semibold text-base", className)}
			{...props}
		/>
	);
}

function DialogDescription({
	className,
	...props
}: DialogPrimitive.Description.Props) {
	return (
		<DialogPrimitive.Description
			className={cn("text-muted-foreground text-sm", className)}
			{...props}
		/>
	);
}

export {
	Dialog,
	DialogClose,
	DialogContent,
	DialogDescription,
	DialogTitle,
	DialogTrigger,
};
