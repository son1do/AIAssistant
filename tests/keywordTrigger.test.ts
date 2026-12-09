import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  addGuildKeywordTrigger,
  clearKeywordTriggerCooldownsForTest,
  formatTriggerReplyText,
  handleKeywordTriggerMessage,
  matchesKeywordTrigger,
} from "../src/discord/keywordTrigger.js";
import {
  getGuildKeywordTriggers,
  removeGuildKeywordTrigger,
} from "../src/state.js";

describe("keywordTrigger", () => {
  it("matchesKeywordTrigger が部分一致・完全一致・前方一致を大文字小文字無視で判定する", () => {
    assert.equal(
      matchesKeywordTrigger("おはよう！今日も頑張ろう", "おはよう", "contains"),
      true,
    );
    assert.equal(
      matchesKeywordTrigger("おはよう！", "おはよう", "exact"),
      false,
    );
    assert.equal(matchesKeywordTrigger("おはよう", "おはよう", "exact"), true);
    assert.equal(
      matchesKeywordTrigger("おはよう世界", "おはよう", "startsWith"),
      true,
    );
    assert.equal(
      matchesKeywordTrigger("やあおはよう", "おはよう", "startsWith"),
      false,
    );
    assert.equal(matchesKeywordTrigger("GG!", "gg", "contains"), true);
  });

  it("キーワード登録・自動リアクション・{user}展開返信・クールダウン・発動カウントが正しく動作する", async () => {
    const guildId = `g-trigger-${Date.now()}`;
    clearKeywordTriggerCooldownsForTest();

    // reaction も reply も未指定は拒否
    const invalid = addGuildKeywordTrigger({
      guildId,
      keyword: "テスト",
      createdBy: "Admin",
    });
    assert.equal(invalid.ok, false);

    const added = addGuildKeywordTrigger({
      guildId,
      keyword: "おはよう",
      matchMode: "contains",
      reaction: "☀️",
      reply: "{user}さん、おはようございます！",
      cooldownSec: 10,
      createdBy: "Admin",
    });
    assert.equal(added.ok, true);
    if (!added.ok) return;

    try {
      const reactions: string[] = [];
      const replies: string[] = [];
      const makeMsg = (content: string, bot = false) => ({
        guildId,
        channelId: "ch-trig",
        author: { bot, displayName: "Alice", username: "alice" },
        member: { displayName: "Alice" },
        content,
        react: async (emoji: string) => {
          reactions.push(emoji);
        },
        reply: async (opts: { content?: string }) => {
          if (opts.content) replies.push(opts.content);
        },
      });

      // 初回発動
      const fired1 = await handleKeywordTriggerMessage(
        makeMsg("おはよう！") as never,
        1_700_000_000_000,
      );
      assert.equal(fired1, 1);
      assert.deepEqual(reactions, ["☀️"]);
      assert.deepEqual(replies, ["Aliceさん、おはようございます！"]);
      assert.equal(getGuildKeywordTriggers(guildId)[0]?.hitCount, 1);

      // クールダウン中（5秒後）はスキップ
      const fired2 = await handleKeywordTriggerMessage(
        makeMsg("おはよう！") as never,
        1_700_000_005_000,
      );
      assert.equal(fired2, 0);

      // クールダウン経過後（11秒後）は再発動
      const fired3 = await handleKeywordTriggerMessage(
        makeMsg("おはよう！") as never,
        1_700_000_011_000,
      );
      assert.equal(fired3, 1);
      assert.equal(getGuildKeywordTriggers(guildId)[0]?.hitCount, 2);

      // Bot 発言は無視
      const firedBot = await handleKeywordTriggerMessage(
        makeMsg("おはよう！", true) as never,
        1_700_000_030_000,
      );
      assert.equal(firedBot, 0);

      assert.equal(
        formatTriggerReplyText("{user} お疲れ！", "Bob"),
        "Bob お疲れ！",
      );
    } finally {
      removeGuildKeywordTrigger(guildId, added.entry.id);
      clearKeywordTriggerCooldownsForTest();
    }
  });
});
