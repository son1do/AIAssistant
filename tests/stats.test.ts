import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  aggregateGuildStats,
  buildBar,
  buildGuildStatsComponents,
  buildGuildStatsEmbed,
  buildSparkline,
  formatLocalDateKey,
} from "../src/discord/statsManager.js";
import {
  clearGuildActivityDaily,
  getGuildActivityDaily,
  recordGuildMessageActivity,
} from "../src/state.js";

describe("statsManager", () => {
  it("buildBar と buildSparkline が空データ・最大値に対して正しく整形される", () => {
    assert.equal(buildBar(0, 10, 8), "░░░░░░░░");
    assert.equal(buildBar(10, 10, 8), "████████");
    assert.equal(buildBar(5, 10, 8), "████░░░░");

    assert.equal(buildSparkline([]), "");
    assert.equal(buildSparkline([0, 0, 0]), "▁▁▁");
    const spark = buildSparkline([0, 2, 5, 10]);
    assert.equal(spark.length, 4);
    assert.equal(spark[0], "▁");
    assert.equal(spark[3], "█");
  });

  it("7日・30日の集計と前期比・ピーク時間帯・チャンネル/メンバーランキングが正しく算出される", () => {
    const guildId = `guild-stats-test-${Date.now()}`;
    const now = new Date("2026-12-07T21:30:00+09:00"); // 2026-12-07 21:30 JST
    const yesterday = new Date("2026-12-06T14:15:00+09:00");
    const prevWeekDay = new Date("2026-11-28T10:00:00+09:00"); // 9日前（前期7日内）
    const expiredDay = new Date("2026-09-01T12:00:00+09:00"); // 90日以上前（60日保持で自動削除対象）

    try {
      clearGuildActivityDaily(guildId);

      recordGuildMessageActivity(guildId, "ch-old", "u-old", "OldUser", expiredDay);
      recordGuildMessageActivity(guildId, "ch-a", "u1", "Alice", prevWeekDay);
      recordGuildMessageActivity(guildId, "ch-a", "u1", "Alice", prevWeekDay);

      recordGuildMessageActivity(guildId, "ch-a", "u1", "Alice", now);
      recordGuildMessageActivity(guildId, "ch-a", "u1", "Alice", now);
      recordGuildMessageActivity(guildId, "ch-b", "u2", "Bob", now);
      recordGuildMessageActivity(guildId, "ch-a", "u1", "Alice", yesterday);

      const daily = getGuildActivityDaily(guildId);
      // 60日より古い日付は自動パージされていること
      assert.equal(daily[formatLocalDateKey(expiredDay)], undefined);

      const summary7 = aggregateGuildStats(daily, 7, now);
      assert.equal(summary7.totalMessages, 4);
      assert.equal(summary7.prevTotalMessages, 2);
      assert.equal(summary7.deltaPercent, 100);
      assert.equal(summary7.activeUsers, 2);
      assert.equal(summary7.activeChannels, 2);
      assert.equal(summary7.topChannels[0].channelId, "ch-a");
      assert.equal(summary7.topChannels[0].count, 3);
      assert.equal(summary7.topUsers[0].userName, "Alice");
      assert.equal(summary7.topUsers[0].count, 3);
      assert.equal(summary7.peakHourBlock?.startHour, 21);

      const summary30 = aggregateGuildStats(daily, 30, now);
      assert.equal(summary30.totalMessages, 6);
      assert.equal(summary30.dailySeries.length, 30);

      const embed7 = buildGuildStatsEmbed("テストサーバー", summary7).toJSON();
      assert.ok(embed7.title?.includes("過去 7 日間"));
      assert.equal(embed7.fields?.length, 4);
      for (const f of embed7.fields ?? []) {
        assert.ok(f.value.length <= 1024, `field ${f.name} exceeded 1024 chars`);
      }

      const embed30 = buildGuildStatsEmbed("テストサーバー", summary30).toJSON();
      assert.ok(embed30.title?.includes("過去 30 日間"));
      for (const f of embed30.fields ?? []) {
        assert.ok(f.value.length <= 1024, `field ${f.name} exceeded 1024 chars`);
      }

      const rows = buildGuildStatsComponents(7);
      assert.equal(rows.length, 1);
      assert.equal(rows[0].components.length, 2);
    } finally {
      clearGuildActivityDaily(guildId);
    }
  });
});
