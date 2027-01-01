import assert from "node:assert/strict";
import { test } from "node:test";

import { findProblems } from "./check-migrations.mjs";

const dangerous = [
	'ALTER TABLE "ticket" DROP COLUMN "phone";',
	"alter table ticket drop phone;",
	'ALTER TABLE "ticket" RENAME COLUMN "title" TO "name";',
	'ALTER TABLE "ticket" RENAME TO "issue";',
	'ALTER TABLE "ticket" ADD COLUMN "phone" text NOT NULL;',
	'ALTER TABLE "ticket" ADD COLUMN "a" text, ADD COLUMN "b" text NOT NULL;',
	'ALTER TABLE "ticket" ALTER COLUMN "phone" SET NOT NULL;',
	'ALTER TABLE "ticket" ALTER COLUMN "phone" SET DATA TYPE integer;',
	'ALTER TABLE "public"."ticket"\n\tDROP COLUMN "phone";',
	'DROP TABLE "ticket";',
	'DELETE FROM "ticket" WHERE id = 1;',
];
const safe = [
	`ALTER TABLE "ticket" ADD COLUMN "priority" text DEFAULT 'normal' NOT NULL;`,
	'ALTER TABLE "ticket" ADD COLUMN "phone" text;',
	'ALTER TABLE "ticket" ALTER COLUMN "phone" DROP NOT NULL;',
	'ALTER TABLE "ticket" DROP CONSTRAINT "ticket_status_check";',
	`ALTER TABLE "ticket" ADD CONSTRAINT "c" CHECK ("type" IS NOT NULL);`,
	'CREATE TABLE "note" ("id" uuid PRIMARY KEY, "body" text NOT NULL);',
	'CREATE INDEX "i" ON "ticket" ("created_at");',
	`INSERT INTO note (body) VALUES ('DROP TABLE ticket');`,
	"-- DROP TABLE ticket\nSELECT 1;",
	'-- 已确认：第二次上线，代码已经不用这一列\nALTER TABLE "ticket" DROP COLUMN "phone";',
];

for (const sql of dangerous) {
	test(`拦住 ${sql}`, () => assert.equal(findProblems(sql).length, 1));
}
for (const sql of safe) {
	test(`放行 ${sql}`, () => assert.deepEqual(findProblems(sql), []));
}
test("只放行写了说明的那一条", () => {
	const sql =
		'-- 已确认：不用了\nALTER TABLE "t" DROP COLUMN "a";--> statement-breakpoint\nALTER TABLE "t" DROP COLUMN "b";';
	assert.equal(findProblems(sql).length, 1);
});
test("没写原因不算确认", () => {
	assert.equal(findProblems('-- 已确认：\nDROP TABLE "t";').length, 1);
});
