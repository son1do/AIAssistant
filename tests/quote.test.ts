import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildQuoteCardEmbed,
  buildQuoteChoices,
} from "../src/commands/quote.js";
import {
  clearGuildQuotesForTest,
  getGuildQuoteThreshold,
  getGuildQuotes,
  removeGuildQuote,
  setGuildQuoteThreshold,
  upsertGuildQuote,
  type GuildQuoteEntry,
} from "../src/state.js";

describe("guild quotes", () => {
  it("名言の保存・重複時のスター数更新・削除・しきい値変更が正しく動く", () => {
    const scopeId = "__test_quote_scope_999999__";
    const sample: GuildQuoteEntry = {
      id: "q00001",
      messageId: "m100",
      channelId: "c100",
      authorId: "u100",
      authorName: "太郎",
      content: "それはそうとラーメン食べたい",
      messageUrl: "https://discord.com/channels/1/2/3",
      stars: 2,
      savedAt: 1_700_000_000_000,
    };

    try {
      clearGuildQuotesForTest(scopeId);
      assert.equal(getGuildQuoteThreshold(scopeId), 2);
      setGuildQuoteThreshold(scopeId, 5);
      assert.equal(getGuildQuoteThreshold(scopeId), 5);

      const first = upsertGuildQuote(scopeId, sample);
      assert.equal(first.added, true);
      assert.equal(getGuildQuotes(scopeId).length, 1);

      // 同じ messageId なら重複登録せずスター数のみ更新
      const second = upsertGuildQuote(scopeId, { ...sample, id: "q99999", stars: 4 });
      assert.equal(second.added, false);
      assert.equal(second.entry.id, "q00001");
      assert.equal(second.entry.stars, 4);
      assert.equal(getGuildQuotes(scopeId).length, 1);

      const choices = buildQuoteChoices("ラーメン", getGuildQuotes(scopeId));
      assert.equal(choices.length, 1);
      assert.equal(choices[0].value, "q00001");

      const embed = buildQuoteCardEmbed(second.entry, "テスト鯖").toJSON();
      assert.match(embed.description ?? "", /ラーメン食べたい/);

      const removed = removeGuildQuote(scopeId, "q00001");
      assert.equal(removed?.id, "q00001");
      assert.equal(getGuildQuotes(scopeId).length, 0);
    } finally {
      clearGuildQuotesForTest(scopeId);
    }
  });
});
