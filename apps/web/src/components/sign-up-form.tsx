import { useForm } from "@tanstack/react-form";
import { Button } from "@team-ticket/ui/components/button";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import z from "zod";

import { authClient } from "@/lib/auth-client";
import { authErrorMessage } from "@/lib/auth-error";

import FormField from "./form-field";

export default function SignUpForm() {
	const router = useRouter();
	const form = useForm({
		defaultValues: { name: "", email: "", password: "" },
		onSubmit: async ({ value }) => {
			await authClient.signUp.email(value, {
				onSuccess: () => router.push("/dashboard"),
				onError: ({ error }) => {
					toast.error(authErrorMessage(error));
				},
			});
		},
		validators: {
			onSubmit: z.object({
				name: z.string().trim().min(2, "名字至少 2 个字"),
				email: z.email("请填写正确的邮箱"),
				password: z.string().min(8, "密码至少 8 位"),
			}),
		},
	});

	return (
		<form
			className="space-y-5"
			noValidate
			onSubmit={(event) => {
				event.preventDefault();
				form.handleSubmit();
			}}
		>
			<form.Field name="name">
				{(field) => (
					<FormField
						autoComplete="name"
						errors={field.state.meta.errors}
						label="名字"
						name={field.name}
						onBlur={field.handleBlur}
						onValueChange={field.handleChange}
						placeholder="团队里的人会看到这个名字"
						value={field.state.value}
					/>
				)}
			</form.Field>
			<form.Field name="email">
				{(field) => (
					<FormField
						autoComplete="email"
						errors={field.state.meta.errors}
						label="邮箱"
						name={field.name}
						onBlur={field.handleBlur}
						onValueChange={field.handleChange}
						type="email"
						value={field.state.value}
					/>
				)}
			</form.Field>
			<form.Field name="password">
				{(field) => (
					<FormField
						autoComplete="new-password"
						errors={field.state.meta.errors}
						label="密码"
						name={field.name}
						onBlur={field.handleBlur}
						onValueChange={field.handleChange}
						placeholder="至少 8 位"
						type="password"
						value={field.state.value}
					/>
				)}
			</form.Field>
			<form.Subscribe selector={(state) => state.isSubmitting}>
				{(isSubmitting) => (
					<Button className="w-full" disabled={isSubmitting} type="submit">
						{isSubmitting ? "注册中…" : "注册"}
					</Button>
				)}
			</form.Subscribe>
		</form>
	);
}
