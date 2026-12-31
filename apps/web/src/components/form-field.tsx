import { Input } from "@team-ticket/ui/components/input";
import { Label } from "@team-ticket/ui/components/label";

// 登录和注册共用：标签 + 输入框 + 错误提示
export default function FormField({
	label,
	errors,
	onValueChange,
	...props
}: Omit<React.ComponentProps<typeof Input>, "onChange"> & {
	name: string;
	label: string;
	errors: ({ message?: string } | undefined)[];
	onValueChange: (value: string) => void;
}) {
	const message = errors[0]?.message;
	const errorId = `${props.name}-error`;
	return (
		<div className="space-y-2">
			<Label htmlFor={props.name}>{label}</Label>
			<Input
				{...props}
				aria-describedby={message ? errorId : undefined}
				aria-invalid={message ? true : undefined}
				id={props.name}
				onChange={(event) => onValueChange(event.target.value)}
			/>
			{message && (
				<p className="text-destructive text-sm" id={errorId}>
					{message}
				</p>
			)}
		</div>
	);
}
