"use client";

import { Button } from "@team-ticket/ui/components/button";
import { useState } from "react";

import Brand from "@/components/brand";
import SignInForm from "@/components/sign-in-form";
import SignUpForm from "@/components/sign-up-form";

export default function LoginPage() {
	const [mode, setMode] = useState<"in" | "up">("in");
	const signingIn = mode === "in";

	return (
		<main className="grid min-h-svh lg:grid-cols-2">
			<div className="flex flex-col p-6 md:p-10">
				<Brand />
				<div className="mx-auto flex w-full max-w-sm flex-1 flex-col justify-center py-12">
					<h1 className="font-semibold text-2xl tracking-tight">
						{signingIn ? "登录" : "注册账号"}
					</h1>
					<p className="mt-2 mb-8 text-muted-foreground text-sm">
						{signingIn
							? "登录后查看你团队的工单。"
							: "注册后可以创建团队，或让管理员用你的邮箱添加你。"}
					</p>
					{signingIn ? <SignInForm /> : <SignUpForm />}
					<p className="mt-6 text-center text-muted-foreground text-sm">
						{signingIn ? "还没有账号？" : "已经有账号？"}
						<Button
							className="px-1.5"
							onClick={() => setMode(signingIn ? "up" : "in")}
							variant="link"
						>
							{signingIn ? "注册" : "去登录"}
						</Button>
					</p>
				</div>
			</div>
			<LoginAside />
		</main>
	);
}

function LoginAside() {
	return (
		<aside className="hidden flex-col justify-center gap-12 bg-[oklch(0.3_0.055_165)] p-14 text-[oklch(0.96_0.012_165)] lg:flex">
			<div>
				<p className="text-balance font-semibold text-4xl leading-tight tracking-tight">
					一张工单，
					<br />
					只归一个人。
				</p>
				<p className="mt-4 max-w-sm text-[oklch(0.82_0.03_165)] leading-relaxed">
					几个人同时抢，只有一个人能抢到。同时修改，也不会互相覆盖。
				</p>
			</div>
			{/* 示意图：一张撕票根的工单 */}
			<div
				aria-hidden
				className="flex w-full max-w-md bg-[oklch(0.97_0.01_165)] text-[oklch(0.25_0.03_165)] [mask:radial-gradient(circle_9px_at_calc(100%-7rem)_0,transparent_98%,#000)_top/100%_51%_no-repeat,radial-gradient(circle_9px_at_calc(100%-7rem)_100%,transparent_98%,#000)_bottom/100%_51%_no-repeat] rounded-lg"
			>
				<div className="flex-1 p-5">
					<p className="font-medium">导出报表时文件名变成乱码</p>
					<p className="mt-1 text-[oklch(0.5_0.03_165)] text-sm">
						Windows 上用 Excel 打开时出现
					</p>
				</div>
				<div className="grid w-28 shrink-0 place-content-center border-[oklch(0.75_0.03_165)] border-l border-dashed text-center">
					<p className="text-[oklch(0.5_0.03_165)] text-xs">负责人</p>
					<p className="mt-0.5 font-semibold">陈默</p>
				</div>
			</div>
		</aside>
	);
}
