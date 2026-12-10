import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  recordGuildIntroCorrect,
  recordGuildThanks,
  resetCommunityExtrasForTests,
  upsertGuildBetEvent,
} from "../src/state.js";
import { startDashboardServer } from "../src/web/dashboard.js";
import { buildArenaBoard } from "../src/web/dashboard/community.js";

describe("ゲーム＆コミュニティ通算アリーナボード", () => {
  it("/intro・/anison・/bet・/thanks の月間＆通算ランキングと総合アリーナスコアを正しく集計する", () => {
    resetCommunityExtrasForTests();
    const gid = "g-arena-1";
    const decNow = Date.parse("2026-12-10T12:00:00+09:00");
    const novNow = Date.parse("2026-11-15T12:00:00+09:00");

    // /intro & /anison
    recordGuildIntroCorrect(gid, "u1", "Alice", "intro", decNow);
    recordGuildIntroCorrect(gid, "u1", "Alice", "intro", decNow);
    recordGuildIntroCorrect(gid, "u1", "Alice", "anison", decNow);
    recordGuildIntroCorrect(gid, "u2", "Bob", "anison", decNow);

    // /bet (12月確定 + 11月確定)
    upsertGuildBetEvent({
      id: "bet-dec",
      guildId: gid,
      channelId: "ch1",
      title: "12月大会",
      options: ["赤", "青"],
      creatorId: "u1",
      creatorName: "Alice",
      status: "resolved",
      winnerIndex: 0,
      bets: {
        u1: { userId: "u1", userName: "Alice", optionIndex: 0, amount: 200, placedAt: decNow },
        u2: { userId: "u2", userName: "Bob", optionIndex: 1, amount: 100, placedAt: decNow },
      },
      createdAt: decNow,
      resolvedAt: decNow,
    });
    upsertGuildBetEvent({
      id: "bet-nov",
      guildId: gid,
      channelId: "ch1",
      title: "11月大会",
      options: ["A", "B"],
      creatorId: "u2",
      creatorName: "Bob",
      status: "resolved",
      winnerIndex: 1,
      bets: {
        u2: { userId: "u2", userName: "Bob", optionIndex: 1, amount: 300, placedAt: novNow },
      },
      createdAt: novNow,
      resolvedAt: novNow,
    });

    // /thanks (12月 + 11月)
    recordGuildThanks({ guildId: gid, month: "2026-12", toUserId: "u2", toUserName: "Bob", coinReward: 30 });
    recordGuildThanks({ guildId: gid, month: "2026-12", toUserId: "u2", toUserName: "Bob", coinReward: 30 });
    recordGuildThanks({ guildId: gid, month: "2026-11", toUserId: "u1", toUserName: "Alice", coinReward: 30 });

    // 月間 (2026-12)
    const monthly = buildArenaBoard({
      month: "2026-12",
      scope: "monthly",
      guildFilter: gid,
    });
    assert.equal(monthly.categories.intro[0]?.userId, "u1");
    assert.equal(monthly.categories.intro[0]?.value, 2);
    assert.equal(monthly.categories.bet[0]?.userId, "u1");
    assert.equal(monthly.categories.bet[0]?.value, 1);
    assert.equal(monthly.categories.thanks[0]?.userId, "u2");
    assert.equal(monthly.categories.thanks[0]?.value, 2);
    assert.equal(monthly.overall[0]?.userId, "u1");
    // Alice: intro(2*15) + anison(1*15) + bet(1*25) = 70
    assert.equal(monthly.overall[0]?.arenaScore, 70);

    // 通算 (all)
    const all = buildArenaBoard({
      month: "2026-12",
      scope: "all",
      guildFilter: gid,
    });
    assert.equal(all.summary.totalBetResolved, 2);
    assert.equal(all.summary.totalThanks, 3);
    const aliceAll = all.overall.find((r) => r.userId === "u1");
    const bobAll = all.overall.find((r) => r.userId === "u2");
    assert.ok(aliceAll && bobAll);
    assert.equal(aliceAll.thanksReceived, 1);
    assert.equal(bobAll.betWins, 1);
  });

  it("GET /api/games/arena が月間・通算データを返し不正月を 400 で拒否する", async () => {
    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      getClientStats: () => ({
        guilds: 1,
        pingMs: 9,
        guildNames: { "g-arena-1": "アリーナ鯖" },
      }),
    });
    try {
      const badRes = await fetch(
        `${running.url}/api/games/arena?month=invalid&scope=monthly`,
      );
      assert.equal(badRes.status, 400);

      const okRes = await fetch(
        `${running.url}/api/games/arena?month=2026-12&scope=all&guildId=g-arena-1`,
      );
      assert.equal(okRes.status, 200);
      const json = (await okRes.json()) as {
        scope: string;
        overall: Array<{ userId: string }>;
      };
      assert.equal(json.scope, "all");
      assert.ok(json.overall.length >= 1);
    } finally {
      await running.close();
    }
  });
});
