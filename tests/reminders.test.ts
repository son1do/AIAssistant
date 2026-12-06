import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  computeNextRemindAt,
  formatReminderRepeatLabel,
  parseRemindSchedule,
  parseRemindTime,
} from "../src/discord/time.js";

describe("parseRemindTime", () => {
  const base = new Date(2026, 10, 29, 10, 0, 0, 0); // 2026-11-29 10:00:00

  it("英語・日本語の相対時間指定を正しくパースできる", () => {
    assert.equal(parseRemindTime("30s", base), base.getTime() + 30_000);
    assert.equal(parseRemindTime("10m", base), base.getTime() + 10 * 60_000);
    assert.equal(
      parseRemindTime("1h30m", base),
      base.getTime() + 90 * 60_000,
    );
    assert.equal(
      parseRemindTime("1時間30分後", base),
      base.getTime() + 90 * 60_000,
    );
    assert.equal(
      parseRemindTime("2日", base),
      base.getTime() + 48 * 3600_000,
    );
  });

  it("HH:MM 指定で未来なら当日、過去なら翌日になる", () => {
    const sameDay = parseRemindTime("21:30", base);
    assert.equal(sameDay, new Date(2026, 10, 29, 21, 30, 0, 0).getTime());

    const nextDay = parseRemindTime("09:00", base);
    assert.equal(nextDay, new Date(2026, 10, 30, 9, 0, 0, 0).getTime());
  });

  it("日付＋時刻指定をパースできる", () => {
    assert.equal(
      parseRemindTime("12/01 09:15", base),
      new Date(2026, 11, 1, 9, 15, 0, 0).getTime(),
    );
    assert.equal(
      parseRemindTime("2026-12-25 20:00", base),
      new Date(2026, 11, 25, 20, 0, 0, 0).getTime(),
    );
  });

  it("不正な形式や過去の日時は null を返す", () => {
    assert.equal(parseRemindTime("", base), null);
    assert.equal(parseRemindTime("あした", base), null);
    assert.equal(parseRemindTime("25:00", base), null);
    assert.equal(parseRemindTime("2026-11-28 09:00", base), null);
  });

  it("毎日・毎週○曜・毎月○日の繰り返し指定を正しくパースできる", () => {
    // base = 2026-11-29 (日曜) 10:00
    const daily = parseRemindSchedule("毎日 22:00", undefined, base);
    assert.deepEqual(daily, {
      remindAt: new Date(2026, 10, 29, 22, 0, 0, 0).getTime(),
      repeat: "daily",
    });

    const weekly = parseRemindSchedule("毎週月曜 09:00", undefined, base);
    assert.deepEqual(weekly, {
      remindAt: new Date(2026, 10, 30, 9, 0, 0, 0).getTime(),
      repeat: "weekly",
    });

    // 同日過去時刻の毎週日曜は来週へ
    const nextSun = parseRemindSchedule("毎週日曜 09:00", undefined, base);
    assert.deepEqual(nextSun, {
      remindAt: new Date(2026, 11, 6, 9, 0, 0, 0).getTime(),
      repeat: "weekly",
    });

    // 毎月25日（時刻省略は 09:00・今月25日は過ぎているので来月12/25）
    const monthly = parseRemindSchedule("毎月25日", undefined, base);
    assert.deepEqual(monthly, {
      remindAt: new Date(2026, 11, 25, 9, 0, 0, 0).getTime(),
      repeat: "monthly",
      repeatDayOfMonth: 25,
    });

    // repeat オプション併用
    const withOpt = parseRemindSchedule("21:00", "daily", base);
    assert.deepEqual(withOpt, {
      remindAt: new Date(2026, 10, 29, 21, 0, 0, 0).getTime(),
      repeat: "daily",
      repeatDayOfMonth: undefined,
    });
  });

  it("繰り返しリマインダーの次回実行日時を月末丸めやオフライン復帰含めて計算できる", () => {
    // 毎日: 2日オフラインだった場合は未来の次回日へスキップ
    const nextDaily = computeNextRemindAt(
      {
        remindAt: new Date(2026, 11, 1, 9, 0).getTime(),
        repeat: "daily",
      },
      new Date(2026, 11, 3, 10, 0),
    );
    assert.equal(nextDaily, new Date(2026, 11, 4, 9, 0).getTime());

    // 毎週
    const nextWeekly = computeNextRemindAt(
      {
        remindAt: new Date(2026, 11, 7, 9, 0).getTime(),
        repeat: "weekly",
      },
      new Date(2026, 11, 7, 9, 0),
    );
    assert.equal(nextWeekly, new Date(2026, 11, 14, 9, 0).getTime());

    // 毎月31日 → 2月は28日へ丸め、3月は再び31日に戻る
    const feb = computeNextRemindAt(
      {
        remindAt: new Date(2027, 0, 31, 10, 0).getTime(),
        repeat: "monthly",
        repeatDayOfMonth: 31,
      },
      new Date(2027, 0, 31, 10, 0),
    );
    assert.equal(feb, new Date(2027, 1, 28, 10, 0).getTime());

    const mar = computeNextRemindAt(
      {
        remindAt: feb!,
        repeat: "monthly",
        repeatDayOfMonth: 31,
      },
      new Date(2027, 1, 28, 10, 0),
    );
    assert.equal(mar, new Date(2027, 2, 31, 10, 0).getTime());

    assert.equal(
      formatReminderRepeatLabel({
        remindAt: mar!,
        repeat: "monthly",
        repeatDayOfMonth: 31,
      }),
      "🔁 毎月31日 10:00",
    );
  });
});
