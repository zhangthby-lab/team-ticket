import AppShell from "@/components/app-shell";

// 登录后的页面共用侧边栏。(app) 只用来分组，不会出现在网址里
export default function AppLayout({ children }: { children: React.ReactNode }) {
	return <AppShell>{children}</AppShell>;
}
