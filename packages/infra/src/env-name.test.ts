import assert from "node:assert/strict";
import { test } from "node:test";
import { envNameOf } from "./env-name.ts";

test("分支名转成能用在域名里的环境名", () => {
  for (const branch of ["feat/login", "fix/修复登录", "feat/A_very-long.branch-name/with/parts", "123"]) {
    assert.match(envNameOf(branch), /^[a-z][a-z0-9-]{0,19}$/, branch);
  }
  assert.match(envNameOf("feat/login"), /^feat-login-[0-9a-f]{4}$/);
  assert.equal(envNameOf("feat/login"), envNameOf("feat/login"));
});

test("转换后相同的分支，环境名也不同", () => {
  assert.notEqual(envNameOf("feat/a-b"), envNameOf("feat/a/b"));
});

test("main 不建分支环境", () => assert.throws(() => envNameOf("main")));
