import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  resetCommunityExtrasForTests,
  saveCountdown,
  saveGuildEvent,
  saveScheduledAnnouncement,
  setGuildBirthday,
  upsertAutomationRule,
} from "../src/state.js";
import { startDashboardServer } from "../src/web/dashboard.js";
import { buildUnifiedMonthlyCalendar } from "../src/web/dashboard/guildAdmin.js";

describe("統合イベントカレンダー（月間カレンダービュー）", () => {
  it("/event・/birthday・/countdown・予約投稿・定時IFTTT を 1 つの月間カレンダーへ正しく統合する", () => {
    resetCommunityExtrasForTests();
    const gid = "g-ucal-1";

    // 1. /event (2026-12-15 21:00 JST)
    saveGuildEvent({
      id: "ev-ucal-1",
      guildId: gid,
      channelId: "ch-ev",
      creatorId: "u1",
      title: "年末ゲーム大会",
      eventAt: Date.parse("2026-12-15T21:00:00+09:00"),
      rsvps: {
        u1: { status: "join", name: "Alice", updatedAt: Date.now() },
        u2: { status: "join", name: "Bob", updatedAt: Date.now() },
      },
      reminded24h: false,
      reminded1h: false,
      closed: false,
      createdAt: Date.now(),
    });

    // 2. /birthday (12月15日)
    setGuildBirthday(gid, {
      userId: "u-bob",
      userName: "Bob",
      month: 12,
      day: 15,
      repeat: "yearly",
      updatedAt: Date.now(),
    });

    // 3. /countdown (2026-12-25)
    saveCountdown({
      id: "cd-ucal-1",
      channelId: "ch-cd",
      userId: "u1",
      title: "クリスマス",
      targetDate: "2026-12-25",
      mode: "milestones",
      hour: 8,
      createdAt: Date.now(),
    });

    // 4. 予約投稿 (2026-12-20 18:30 JST)
    saveScheduledAnnouncement({
      id: "sa-ucal-1",
      channelId: "ch-ann",
      content: "イベント告知",
      embed: { title: "冬イベントのお知らせ", mode: "v2" },
      sendAt: Date.parse("2026-12-20T18:30:00+09:00"),
      createdAt: Date.now(),
    });

    // 5. 定時 IFTTT (毎日 09:00 JST)
    upsertAutomationRule({
      id: "ifttt-ucal-1",
      guildId: gid,
      name: "朝のあいさつ",
      enabled: true,
      triggerType: "schedule_time",
      triggerTimeJst: "09:00",
      actionType: "send_message",
      actionChannelId: "ch-daily",
      actionMessage: "おはようございます",
      cooldownSec: 0,
      hitCount: 0,
      createdAt: Date.now(),
    });

    const cal = buildUnifiedMonthlyCalendar({
      month: "2026-12",
      guildNames: { [gid]: "カレンダー鯖" },
      guildFilter: gid,
    });

    assert.equal(cal.month, "2026-12");
    assert.equal(cal.daysInMonth, 31);
    assert.equal(cal.counts.event, 1);
    assert.equal(cal.counts.birthday, 1);
    assert.equal(cal.counts.countdown, 1);
    assert.equal(cal.counts.announcement, 1);
    assert.equal(cal.counts.ifttt, 1);

    const dec15 = cal.itemsByDate["2026-12-15"] ?? [];
    assert.equal(dec15.length, 2);
    assert.ok(dec15.some((i) => i.type === "event" && i.title === "年末ゲーム大会"));
    assert.ok(dec15.some((i) => i.type === "birthday" && i.title.includes("Bob")));

    const dec20 = cal.itemsByDate["2026-12-20"] ?? [];
    assert.ok(dec20.some((i) => i.type === "announcement" && i.time === "18:30"));

    const dec25 = cal.itemsByDate["2026-12-25"] ?? [];
    assert.ok(dec25.some((i) => i.type === "countdown" && i.title === "クリスマス"));

    assert.equal(cal.dailyIftttRules.length, 1);
    assert.equal(cal.dailyIftttRules[0]?.time, "09:00");
  });

  it("GET /api/guild-admin/unified-calendar が不正月を400で拒否し正常月を返す", async () => {
    const running = await startDashboardServer({
      port: 0,
      host: "127.0.0.1",
      getClientStats: () => ({
        guilds: 1,
        pingMs: 8,
        guildNames: { "g-ucal-1": "カレンダー鯖" },
      }),
    });
    try {
      const badRes = await fetch(
        `${running.url}/api/guild-admin/unified-calendar?month=2026-99`,
      );
      assert.equal(badRes.status, 400);

      const okRes = await fetch(
        `${running.url}/api/guild-admin/unified-calendar?month=2026-12&guildId=g-ucal-1`,
      );
      assert.equal(okRes.status, 200);
      const json = (await okRes.json()) as {
        month: string;
        daysInMonth: number;
        counts: { event: number };
      };
      assert.equal(json.month, "2026-12");
      assert.equal(json.daysInMonth, 31);
      assert.ok(json.counts.event >= 1);
    } finally {
      await running.close();
    }
  });

  it("ゼロ埋めなし・スラッシュ区切りの2月カウントダウンも正規化表示され scheduledMonths へ集約される", () => {
    saveCountdown({
      id: "cd-feb-unpadded",
      channelId: "ch-ucal-1",
      userId: "u-1",
      title: "2月リリース記念",
      targetDate: "2027-2-5",
      mode: "milestones",
      hour: 9,
      note: "予約済み",
      createdAt: Date.now(),
    });
    saveCountdown({
      id: "cd-feb-slash",
      channelId: "ch-ucal-1",
      userId: "u-1",
      title: "2月イベント",
      targetDate: "2027/02/14",
      mode: "daily",
      hour: 8,
      createdAt: Date.now(),
    });
    const febCal = buildUnifiedMonthlyCalendar({
      month: "2027-02",
      guildNames: { "g-ucal-1": "カレンダー鯖" },
    });
    assert.equal(febCal.counts.countdown, 2);
    assert.equal(febCal.itemsByDate["2027-02-05"]?.[0]?.title, "2月リリース記念");
    assert.equal(febCal.itemsByDate["2027-02-14"]?.[0]?.title, "2月イベント");
    const febSummary = febCal.scheduledMonths.find((m) => m.month === "2027-02");
    assert.ok(febSummary);
    assert.equal(febSummary.countdownCount, 2);
    // 12月表示中でも全月累計 totalCounts.countdown に2月分も含まれる
    const decCal = buildUnifiedMonthlyCalendar({
      month: "2026-12",
      guildNames: { "g-ucal-1": "カレンダー鯖" },
    });
    assert.ok(decCal.totalCounts.countdown >= 3);
  });
});
