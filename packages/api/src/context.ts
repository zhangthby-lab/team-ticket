import type { Session } from "@team-ticket/auth";

import type { GoClient } from "./go-client";

// 这里没有数据库：业务数据都经过 Go，Node 只在登录时读写数据库
export type Context = {
	session: Session | null;
	go: GoClient;
};
