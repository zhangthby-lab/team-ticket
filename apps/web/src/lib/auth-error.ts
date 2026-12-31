const messages: Record<string, string> = {
	INVALID_EMAIL_OR_PASSWORD: "邮箱或密码不对",
	USER_ALREADY_EXISTS: "这个邮箱已经注册过，请直接登录",
	USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL: "这个邮箱已经注册过，请直接登录",
};

// better-auth 返回的是英文，常见的几种换成中文
export function authErrorMessage(error: { code?: string; status: number }) {
	if (error.status === 429) return "操作太频繁，请稍后再试";
	return messages[error.code ?? ""] ?? "暂时无法完成，请稍后再试";
}
