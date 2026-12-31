const relative = new Intl.RelativeTimeFormat("zh-CN", { numeric: "auto" });
const date = new Intl.DateTimeFormat("zh-CN", { dateStyle: "medium" });
const dateTime = new Intl.DateTimeFormat("zh-CN", {
	dateStyle: "medium",
	timeStyle: "short",
});

export const formatDate = (value: string) => date.format(new Date(value));
export const formatDateTime = (value: string) =>
	dateTime.format(new Date(value));

// 一周内显示“3 小时前”，更早的显示日期
export function formatRelative(value: string) {
	const minutes = Math.round((Date.now() - new Date(value).getTime()) / 60_000);
	if (minutes < 1) return "刚刚";
	if (minutes < 60) return relative.format(-minutes, "minute");
	const hours = Math.round(minutes / 60);
	if (hours < 24) return relative.format(-hours, "hour");
	const days = Math.round(hours / 24);
	return days < 7 ? relative.format(-days, "day") : formatDate(value);
}
