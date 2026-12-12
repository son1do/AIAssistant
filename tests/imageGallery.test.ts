import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { searchGuildImageGallery } from "../src/discord/imageGalleryManager.js";
import {
  addGuildImageGalleryEntry,
  getGuildImageGallery,
  getGuildImageGalleryConfig,
} from "../src/state.js";
import type { GuildImageGalleryEntry } from "../src/state/types.js";
import {
  resetAccessControlForTests,
  startDashboardServer,
} from "../src/web/dashboard.js";

function makeEntry(
  overrides: Partial<GuildImageGalleryEntry> & { id: string; guildId: string },
): GuildImageGalleryEntry {
  return {
    channelId: "ch-1",
    channelName: "雑談",
    messageId: `msg-${overrides.id}`,
    messageUrl: `https://discord.com/channels/${overrides.guildId}/ch-1/msg-${overrides.id}`,
    authorId: "u-1",
    authorName: "Taro",
    imageUrl: `https://cdn.discordapp.com/attachments/1/2/${overrides.id}.png`,
    fileName: `${overrides.id}.png`,
    caption: "",
    category: "other",
    summary: "サンプル画像",
    tags: [],
    aiTagged: true,
    createdAt: Date.parse("2026-12-10T12:00:00+09:00"),
    ...overrides,
  };
}

describe("server image gallery & AI auto-tag search", () => {
  it("自然言語の日付表現（先月のスクショ・今月のラーメン等）とタグで正確に検索できる", () => {
    const now = new Date("2026-12-12T12:00:00+09:00");
    const entries: GuildImageGalleryEntry[] = [
      makeEntry({
        id: "img-1",
        guildId: "g-gal-unit",
        category: "food",
        summary: "濃厚豚骨ラーメンと味玉",
        tags: ["ラーメン", "豚骨", "飯テロ"],
        createdAt: Date.parse("2026-12-10T18:00:00+09:00"),
      }),
      makeEntry({
        id: "img-2",
        guildId: "g-gal-unit",
        category: "screenshot",
        summary: "FF14 レイドクリア画面",
        tags: ["FF14", "ゲーム", "スクショ"],
        createdAt: Date.parse("2026-11-20T22:00:00+09:00"),
      }),
      makeEntry({
        id: "img-3",
        guildId: "g-gal-unit",
        category: "screenshot",
        summary: "今月のゲームスコア画面",
        tags: ["スコア", "ゲーム"],
        createdAt: Date.parse("2026-12-05T20:00:00+09:00"),
      }),
      makeEntry({
        id: "img-4",
        guildId: "g-gal-unit",
        category: "illustration",
        summary: "オリジナルキャラクターのイラスト",
        tags: ["イラスト", "キャラ"],
        createdAt: Date.parse("2026-11-15T15:00:00+09:00"),
      }),
    ];

    // 1. 「ラーメン」で飯テロ画像をヒット
    const ramenRes = searchGuildImageGallery(entries, { query: "ラーメン", now });
    assert.equal(ramenRes.matchedCount, 1);
    assert.equal(ramenRes.entries[0]?.id, "img-1");

    // 2. 「先月のスクショ」で 2026年11月 の screenshot のみをヒット
    const lastMonthSs = searchGuildImageGallery(entries, {
      query: "先月のスクショ",
      now,
    });
    assert.equal(lastMonthSs.matchedCount, 1);
    assert.equal(lastMonthSs.entries[0]?.id, "img-2");
    assert.ok(lastMonthSs.appliedDateLabel?.includes("2026年11月"));

    // 3. カテゴリ集計・人気タグ集計
    assert.equal(lastMonthSs.categoryCounts.food, 1);
    assert.equal(lastMonthSs.categoryCounts.screenshot, 2);
    assert.equal(lastMonthSs.categoryCounts.illustration, 1);
    assert.equal(lastMonthSs.topTags[0]?.tag, "ゲーム");
    assert.equal(lastMonthSs.topTags[0]?.count, 2);
  });

  it("ダッシュボード /api/gallery の検索・自動収集 ON/OFF・個別削除が一貫動作する", async () => {
    resetAccessControlForTests();
    const gid = "g-gal-api";
    addGuildImageGalleryEntry(
      makeEntry({
        id: "api-img-1",
        guildId: gid,
        category: "food",
        summary: "味噌ラーメン大盛り",
        tags: ["ラーメン", "飯テロ"],
      }),
    );
    addGuildImageGalleryEntry(
      makeEntry({
        id: "api-img-2",
        guildId: gid,
        category: "illustration",
        summary: "背景アート作品",
        tags: ["イラスト", "風景"],
      }),
    );

    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      token: "admin-secret",
      getClientStats: () => ({
        guilds: 1,
        pingMs: 10,
        guildNames: { [gid]: "ギャラリー鯖" },
      }),
    });
    try {
      const headers = {
        Authorization: "Bearer admin-secret",
        "Content-Type": "application/json",
      };

      const searchRes = await fetch(
        `${running.url}/api/gallery?guildId=${gid}&q=${encodeURIComponent("ラーメン")}`,
        { headers },
      );
      assert.equal(searchRes.status, 200);
      const body = (await searchRes.json()) as {
        totalCount: number;
        matchedCount: number;
        entries: Array<{ id: string }>;
      };
      assert.equal(body.totalCount, 2);
      assert.equal(body.matchedCount, 1);
      assert.equal(body.entries[0]?.id, "api-img-1");

      const cfgRes = await fetch(`${running.url}/api/gallery/config`, {
        method: "POST",
        headers,
        body: JSON.stringify({ guildId: gid, enabled: false }),
      });
      assert.equal(cfgRes.status, 200);
      assert.equal(getGuildImageGalleryConfig(gid).enabled, false);

      const delRes = await fetch(
        `${running.url}/api/gallery/${gid}/api-img-1`,
        { method: "DELETE", headers },
      );
      assert.equal(delRes.status, 200);
      assert.equal(getGuildImageGallery(gid).length, 1);
    } finally {
      await running.close();
    }
  });
});
