import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMonthlyRecapEmbed,
  formatMonthLabel,
  getPreviousMonthKey,
  shouldSendMonthlyRecap,
} from "../src/discord/recapGenerator.js";
import {
  getGuildRecapConfig,
  removeGuildRecapConfig,
  setGuildRecapConfig,
} from "../src/state.js";

describe("recapGenerator", () => {
  it("前月キー算出・毎月1日の発行タイミング判定・新聞Embed構築が正しく動く", () => {
    assert.equal(getPreviousMonthKey(new Date(2026, 0, 1)), "2025-12");
    assert.equal(getPreviousMonthKey(new Date(2026, 11, 1)), "2026-11");
    assert.equal(formatMonthLabel("2026-11"), "2026年11月号");

    // 毎月1日の指定時刻前 → false
    assert.equal(
      shouldSendMonthlyRecap({ hour: 9 }, new Date(2026, 11, 1, 8, 59)).due,
      false,
    );
    // 毎月1日の指定時刻以降 → true (対象は先月 2026-11)
    const dueRes = shouldSendMonthlyRecap(
      { hour: 9 },
      new Date(2026, 11, 1, 9, 10),
    );
    assert.equal(dueRes.due, true);
    assert.equal(dueRes.targetMonthKey, "2026-11");

    // 同月発行済み → false
    assert.equal(
      shouldSendMonthlyRecap(
        { hour: 9, lastSentMonth: "2026-11" },
        new Date(2026, 11, 1, 10, 0),
      ).due,
      false,
    );
    // 2日以降は false
    assert.equal(
      shouldSendMonthlyRecap({ hour: 9 }, new Date(2026, 11, 2, 9, 0)).due,
      false,
    );

    const embed = buildMonthlyRecapEmbed(
      "テストサーバー",
      {
        monthKey: "2026-11",
        totalRequests: 120,
        topFeatures: [{ name: "/ogiri", requests: 40 }],
        topUsers: [{ userId: "u1", name: "太郎", requests: 35 }],
        monthlyQuoteCount: 1,
        topQuotes: [
          {
            id: "q1",
            messageId: "m1",
            channelId: "c1",
            authorId: "u1",
            authorName: "太郎",
            content: "大喜利で神ボケ連発",
            messageUrl: "https://discord.com/channels/1/2/3",
            stars: 5,
            savedAt: Date.now(),
          },
        ],
        quotesAreAllTimeFallback: false,
      },
      "**【見出し】大喜利フィーバー到来！**\n今月は大喜利が大盛り上がりでした。",
    ).toJSON();

    assert.match(embed.title ?? "", /テストサーバー 月間ハイライト新聞（2026年11月号）/);
    assert.match(embed.fields?.[0]?.value ?? "", /\/ogiri/);
    assert.match(embed.fields?.[2]?.value ?? "", /大喜利で神ボケ連発/);
  });

  it("サーバー別月間新聞自動発行設定の永続化と解除が正しく動く", () => {
    const guildId = `__test_recap_guild_${Date.now()}__`;
    try {
      removeGuildRecapConfig(guildId);
      setGuildRecapConfig({
        guildId,
        channelId: "ch-recap-1",
        hour: 9,
        updatedAt: Date.now(),
      });
      const loaded = getGuildRecapConfig(guildId);
      assert.ok(loaded);
      assert.equal(loaded.channelId, "ch-recap-1");
      assert.equal(loaded.hour, 9);

      assert.equal(removeGuildRecapConfig(guildId), true);
      assert.equal(getGuildRecapConfig(guildId), undefined);
    } finally {
      removeGuildRecapConfig(guildId);
    }
  });
});
