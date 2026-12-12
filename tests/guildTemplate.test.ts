import assert from "node:assert/strict";
import test from "node:test";
import {
  exportGuildSettingsTemplate,
  importGuildSettingsTemplate,
} from "../src/discord/guildTemplate.js";
import {
  getAllAutomationRules,
  getAllGuildDisabledCommands,
  getDashboardChatSettingsSnapshot,
  getGuildKeywordTriggers,
  getGuildQuoteThreshold,
  setGuildAdminGuard,
  setGuildCommandsDisabledBulk,
  setGuildQuoteThreshold,
  upsertAutomationRule,
  upsertGuildKeywordTrigger,
} from "../src/state.js";

test("guildTemplate: ギルド設定の丸ごとエクスポート＆別サーバーへのインポートが動作する", () => {
  const src = `tpl-src-${Date.now()}`;
  const dst = `tpl-dst-${Date.now()}`;

  setGuildAdminGuard(src, true);
  setGuildCommandsDisabledBulk(src, ["bet", "gacha"], true);
  setGuildQuoteThreshold(src, 7);
  upsertGuildKeywordTrigger({
    id: "kw-src-1",
    guildId: src,
    keyword: "おつかれ",
    reply: "おつかれさま！",
    matchMode: "contains",
    cooldownSec: 15,
    enabled: true,
    hitCount: 0,
    createdBy: "tester",
    createdAt: Date.now(),
  });
  upsertAutomationRule({
    id: "ifttt-src-1",
    guildId: src,
    name: "テストルール",
    enabled: true,
    trigger: { type: "keyword", keyword: "集合" },
    action: { type: "send_message", channelId: "ch-1", content: "集合！" },
    createdAt: Date.now(),
    triggerCount: 5,
  });

  const tpl = exportGuildSettingsTemplate(src, "Source Guild");
  assert.equal(tpl.version, 1);
  assert.equal(tpl.sections.adminGuard, true);
  assert.deepEqual(tpl.sections.disabledCommands.sort(), ["bet", "gacha"]);
  assert.equal(tpl.sections.quoteThreshold, 7);
  assert.equal(tpl.sections.keywordTriggers.length, 1);
  assert.equal(tpl.sections.automationRules.length, 1);

  const res = importGuildSettingsTemplate(dst, tpl);
  assert.equal(res.targetGuildId, dst);
  assert.equal(res.commandsChanged, true);
  assert.equal(res.counts.disabledCommands, 2);
  assert.equal(res.counts.keywordTriggers, 1);
  assert.equal(res.counts.automationRules, 1);

  assert.equal(
    getDashboardChatSettingsSnapshot().adminGuardGuildIds.includes(dst),
    true,
  );
  assert.deepEqual(
    (getAllGuildDisabledCommands()[dst] ?? []).sort(),
    ["bet", "gacha"],
  );
  assert.equal(getGuildQuoteThreshold(dst), 7);
  assert.equal(getGuildKeywordTriggers(dst).length, 1);
  assert.equal(
    getAllAutomationRules().filter((r) => r.guildId === dst).length,
    1,
  );

  // 不正テンプレートはエラー
  assert.throws(() => importGuildSettingsTemplate(dst, { version: 99 }));
});
