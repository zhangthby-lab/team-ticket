// 检查这次新加的数据库迁移，拦住会让正在运行的旧代码报错的 SQL。
// 它只认写法，不懂业务，不能代替人工审查。
// 确实要执行的，在那条 SQL 上面加一行注释说明原因：-- 已确认：第二次上线，代码已经不用这一列
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";

const DIR = "packages/db/src/migrations";

// 针对 ALTER TABLE 里的每个动作
const actionRules = [
	[/^DROP (?!CONSTRAINT\b)/i, "删列：先上线不再使用它的代码，下一次再删"],
	[
		/^RENAME (?!CONSTRAINT\b)/i,
		"改名：旧代码还在用原来的名字，要分几次上线：加新的、补数据、换过去、再删旧的",
	],
	[
		/^ADD (?!CONSTRAINT\b|CHECK\b|FOREIGN\b|UNIQUE\b|PRIMARY\b)(?=.*\bNOT NULL\b)(?!.*\b(?:DEFAULT|GENERATED)\b)/i,
		"加必填列但没有默认值：旧数据没有值，旧代码也不会填。加 DEFAULT，或先允许为空",
	],
	[
		/^ALTER .*\bSET NOT NULL\b/i,
		"改成必填：先确认没有空值，并且线上代码都会填这一列",
	],
	[
		/^ALTER .*\b(?:SET DATA )?TYPE\b/i,
		"改类型：可能长时间锁表，旧代码也可能读不了",
	],
];
// 针对整条 SQL
const statementRules = [
	[/^DROP (?:TABLE|SCHEMA|TYPE|VIEW)\b/i, "删除表或类型：数据找不回来"],
	[/^(?:TRUNCATE|DELETE)\b/i, "删除数据：数据找不回来"],
];

export function findProblems(sql) {
	const problems = [];
	for (const raw of sql.split(/--> statement-breakpoint|;/)) {
		if (/^[ \t]*--[ \t]*已确认[：:][ \t]*\S/m.test(raw)) continue;
		// 去掉注释和字符串里的内容，避免误判
		const statement = raw
			.replace(/--.*$/gm, "")
			.replace(/'[^']*'/g, "''")
			.replace(/\s+/g, " ")
			.trim();
		const alter = statement.match(
			/^ALTER TABLE (?:IF EXISTS )?(?:ONLY )?(?:"[^"]+"|[\w.]+)(?:\."[^"]+")? (.+)$/i,
		);
		const actions =
			alter?.[1].split(/, ?(?=(?:ADD|DROP|ALTER|RENAME) )/i) ?? [];
		for (const [text, rules] of [
			[statement, statementRules],
			...actions.map((action) => [action, actionRules]),
		]) {
			const rule = rules.find(([pattern]) => pattern.test(text));
			if (rule) problems.push({ statement, reason: rule[1] });
		}
	}
	return problems;
}

function main() {
	// HEAD^1 是合并之前的 main
	const changes = execFileSync(
		"git",
		["diff", "--no-renames", "--name-status", "HEAD^1", "HEAD", "--", DIR],
		{ encoding: "utf8" },
	)
		.split("\n")
		.filter((line) => line.endsWith(".sql"))
		.map((line) => line.split("\t"));

	let failed = false;
	const fail = (file, message) => {
		failed = true;
		console.log(`::error file=${file}::${message}`);
	};
	for (const [status, file] of changes) {
		if (status !== "A") {
			fail(file, "不能修改或删除已有的迁移，它可能已经在线上执行过。请新建一个");
			continue;
		}
		for (const { statement, reason } of findProblems(
			readFileSync(file, "utf8"),
		)) {
			fail(file, `${reason}。SQL：${statement}`);
		}
	}
	if (failed) process.exit(1);
	console.log(`检查了 ${changes.length} 个新迁移，没有发现危险的 SQL`);
}

if (import.meta.main) main();
