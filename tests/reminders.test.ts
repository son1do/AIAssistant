import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { parseRemindTime } from "../src/discord/time.js";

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
});
