import assert from "node:assert/strict";
import test from "node:test";
import {
  cancelPendingPowerAction,
  executeOsPowerAction,
  getPowerManagerSnapshot,
  isDailyPowerScheduleDue,
  resetPowerManagerForTests,
  scheduleOneShotPowerAction,
  updateDailyPowerSchedule,
} from "../src/discord/powerManager.js";

test("powerManager: タイマー予約・キャンセル・定時スケジュール30分ウィンドウ判定が動作する", async () => {
  resetPowerManagerForTests();

  const task = scheduleOneShotPowerAction({
    action: "sleep",
    delayMinutes: 30,
    requestedBy: "tester",
    dryRun: true,
  });
  assert.equal(task.action, "sleep");
  assert.ok(getPowerManagerSnapshot().pending?.id === task.id);

  const cancelled = cancelPendingPowerAction();
  assert.equal(cancelled.cancelled, true);
  assert.equal(getPowerManagerSnapshot().pending, null);

  const dryMsg = await executeOsPowerAction("sleep", { dryRun: true });
  assert.ok(dryMsg.includes("dryRun"));

  // 定時スケジュール（毎日 03:00 JST = 18:00 UTC）
  const daily = updateDailyPowerSchedule({
    enabled: true,
    action: "sleep",
    hourJst: 3,
    minuteJst: 0,
  });
  // 02:55 JST (17:55 UTC) -> 未発火
  assert.equal(
    isDailyPowerScheduleDue(daily, new Date(Date.UTC(2026, 11, 12, 17, 55, 0)))
      .due,
    false,
  );
  // 03:05 JST (18:05 UTC) -> 発火
  const due = isDailyPowerScheduleDue(
    daily,
    new Date(Date.UTC(2026, 11, 12, 18, 5, 0)),
  );
  assert.equal(due.due, true);
  // 03:45 JST (18:45 UTC) -> 30分超過のため再起動誤爆防止でスキップ
  assert.equal(
    isDailyPowerScheduleDue(daily, new Date(Date.UTC(2026, 11, 12, 18, 45, 0)))
      .due,
    false,
  );
  // 同日二重実行防止
  assert.equal(
    isDailyPowerScheduleDue(
      { ...daily, lastExecutedDateKey: due.dateKey },
      new Date(Date.UTC(2026, 11, 12, 18, 10, 0)),
    ).due,
    false,
  );

  resetPowerManagerForTests();
});
