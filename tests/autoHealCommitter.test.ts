import assert from "node:assert/strict";
import test from "node:test";
import type { Client } from "discord.js";
import {
  applyEditsToText,
  extractTargetSourceFromStack,
  isAutoHealPathAllowed,
  parseAutoHealPatchJson,
  resetAutoHealForTests,
  sendAutoHealTestNotification,
  updateAutoHealConfig,
} from "../src/discord/autoHealCommitter.js";

test("autoHealCommitter: 安全パス保護・スタック抽出・パッチJSON解析・適用・Discord通知が動作する", async () => {
  resetAutoHealForTests();

  // パス安全ガード
  assert.equal(isAutoHealPathAllowed("src/discord/watchNotifier.ts"), true);
  assert.equal(isAutoHealPathAllowed("tests/watch.test.ts"), true);
  assert.equal(isAutoHealPathAllowed(".env"), false);
  assert.equal(isAutoHealPathAllowed("src/config.ts"), false);
  assert.equal(isAutoHealPathAllowed("src/discord/adminGuard.ts"), false);
  assert.equal(isAutoHealPathAllowed("src/discord/autoHealCommitter.ts"), false);
  assert.equal(isAutoHealPathAllowed("src/web/dashboard/accessControl.ts"), false);
  assert.equal(isAutoHealPathAllowed("../secret.ts"), false);
  assert.equal(isAutoHealPathAllowed("package.json"), false);

  // スタックトレース抽出（Windows dist/*.js -> src/*.ts）
  const stack =
    "TypeError: Cannot read properties of undefined\n    at foo (file:///C:/Users/sonido/Desktop/github/AIAssistant/dist/discord/watchNotifier.js:412:15)";
  const extracted = extractTargetSourceFromStack(stack);
  assert.deepEqual(extracted, {
    relPath: "src/discord/watchNotifier.ts",
    line: 412,
  });

  // パッチ JSON パース＆適用
  const plan = parseAutoHealPatchJson(
    '{"reason":"nullチェックを追加","commitMessage":"guard undefined value in helper","edits":[{"target":"return x.trim();","replacement":"return (x ?? \\"\\").trim();"}]}',
  );
  assert.ok(plan);
  assert.equal(plan.commitMessage, "guard undefined value in helper");

  const applied = applyEditsToText(
    "function f(x) {\n  return x.trim();\n}\n",
    plan.edits,
  );
  assert.equal(applied.ok, true);
  assert.ok(applied.next.includes('(x ?? "").trim()'));

  // 設定クランプ
  const cfg = updateAutoHealConfig({
    enabled: true,
    maxDailyAttempts: 99,
    cooldownMinutes: 1,
    maxDiffLines: 1000,
  });
  assert.equal(cfg.maxDailyAttempts, 10);
  assert.equal(cfg.cooldownMinutes, 10);
  assert.equal(cfg.maxDiffLines, 300);

  // Discord チャンネル通知テスト
  updateAutoHealConfig({ channelId: "ch-heal-1", notifyOwnerDm: false });
  const sent: unknown[] = [];
  const fakeClient = {
    channels: {
      fetch: async () => ({
        isTextBased: () => true,
        send: async (p: unknown) => {
          sent.push(p);
        },
      }),
    },
    users: { fetch: async () => ({ send: async () => {} }) },
  } as unknown as Client;
  const notifyRes = await sendAutoHealTestNotification(fakeClient);
  assert.equal(notifyRes.sentChannel, true);
  assert.equal(sent.length, 1);

  resetAutoHealForTests();
});
