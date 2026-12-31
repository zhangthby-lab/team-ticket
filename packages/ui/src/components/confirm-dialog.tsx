"use client";

import { AlertDialog } from "@base-ui/react/alert-dialog";

import { Button } from "./button";

// 不能撤销的操作，先让用户确认一次。
// forceRender：从抽屉里打开时，默认不会再加一层遮罩，这里强制加上
export function ConfirmDialog({
	open,
	onOpenChange,
	title,
	description,
	confirmLabel,
	onConfirm,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	title: string;
	description: string;
	confirmLabel: string;
	onConfirm: () => void;
}) {
	return (
		<AlertDialog.Root onOpenChange={onOpenChange} open={open}>
			<AlertDialog.Portal>
				<AlertDialog.Backdrop
					forceRender
					className="fixed inset-0 z-50 bg-black/40 duration-200 data-closed:animate-out data-closed:fade-out-0 data-open:animate-in data-open:fade-in-0"
				/>
				<AlertDialog.Popup className="fixed top-1/2 left-1/2 z-50 w-[calc(100vw-2rem)] max-w-sm -translate-x-1/2 -translate-y-1/2 rounded-xl bg-popover p-5 text-popover-foreground shadow-xl outline-none duration-200 data-closed:animate-out data-closed:fade-out-0 data-open:animate-in data-open:fade-in-0 motion-reduce:animate-none">
					<AlertDialog.Title className="font-semibold text-base">
						{title}
					</AlertDialog.Title>
					<AlertDialog.Description className="mt-1.5 text-muted-foreground text-sm">
						{description}
					</AlertDialog.Description>
					<div className="mt-5 flex justify-end gap-2">
						<AlertDialog.Close render={<Button variant="outline" />}>
							取消
						</AlertDialog.Close>
						<AlertDialog.Close
							onClick={onConfirm}
							render={<Button variant="destructive" />}
						>
							{confirmLabel}
						</AlertDialog.Close>
					</div>
				</AlertDialog.Popup>
			</AlertDialog.Portal>
		</AlertDialog.Root>
	);
}
