import assert from "node:assert/strict";
import test from "node:test";
import {
  buildGuildVcStatsSummary,
} from "../src/discord/vcStatsManager.js";
import {
  clearGuildVcStats,
  getGuildVcAccessLogs,
  getGuildVcStatsMonthly,
  recordGuildVcAccessLog,
  recordVcRoomDuration,
  recordVcUserDuration,
} from "../src/state.js";

test("vcStatsReset: 指定サーバーの通話統計と入退室ログだけをリセットし他サーバーは保持する", () => {
  const guildA = `vc-reset-a-${Date.now()}`;
  const guildB = `vc-reset-b-${Date.now()}`;
  const month = "2026-12";

  recordVcRoomDuration({
    guildId: guildA,
    month,
    seconds: 3600,
    hourKey: "1",
    incrementSession: true,
  });
  recordGuildVcAccessLog({
    id: "log-a-1",
    guildId: guildA,
    userId: "u-1",
    userName: "Alice",
    action: "join",
    channelId: "vc-1",
    channelName: "雑談VC",
    at: Date.now(),
  });

  recordVcRoomDuration({
    guildId: guildB,
    month,
    seconds: 1800,
    hourKey: "22",
    incrementSession: true,
  });

  assert.ok(getGuildVcStatsMonthly(guildA, month));
  assert.equal(getGuildVcAccessLogs(guildA, 10).length, 1);

  const res = clearGuildVcStats(guildA, { clearAccessLogs: true });
  assert.equal(res.removedMonths, 1);
  assert.equal(res.clearedLogs, true);

  // サーバー A は空、サーバー B は無傷
  assert.equal(getGuildVcStatsMonthly(guildA, month), undefined);
  assert.equal(getGuildVcAccessLogs(guildA, 10).length, 0);
  assert.equal(getGuildVcStatsMonthly(guildB, month)?.totalRoomSeconds, 1800);

  // 掃除
  clearGuildVcStats(guildB, { clearAccessLogs: true });
});

test("vcStatsSummary: デフォルトはTop5、topUsersLimit: 0 で6位以降も含め全員を降順取得できる", () => {
  const guildId = `vc-rank-all-${Date.now()}`;
  const month = "2026-12";
  for (let i = 1; i <= 7; i++) {
    recordVcUserDuration({
      guildId,
      month,
      userId: `u-${i}`,
      name: `User${i}`,
      seconds: i * 600,
      hourKey: "21",
      incrementSession: true,
    });
  }

  const defaultSummary = buildGuildVcStatsSummary(guildId, month);
  assert.equal(defaultSummary.topUsers.length, 5);
  assert.equal(defaultSummary.topUsers[0]?.userId, "u-7");
  assert.equal(defaultSummary.topUsers[4]?.userId, "u-3");

  const allSummary = buildGuildVcStatsSummary(guildId, month, Date.now(), {
    topUsersLimit: 0,
  });
  assert.equal(allSummary.topUsers.length, 7);
  assert.equal(allSummary.topUsers[5]?.userId, "u-2");
  assert.equal(allSummary.topUsers[6]?.userId, "u-1");

  clearGuildVcStats(guildId, { clearAccessLogs: true });
});
