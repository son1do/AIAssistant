import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  formatLocalDateKey,
  formatLocalTimeHHMM,
  parseDailyTime,
} from "../src/discord/digestTime.js";

describe("digestTime helpers", () => {
  it("HH:MM を 2 桁ゼロ埋め形式に正規化できる", () => {
    assert.equal(parseDailyTime("8:00"), "08:00");
    assert.equal(parseDailyTime("08:30"), "08:30");
    assert.equal(parseDailyTime("23:59"), "23:59");
    assert.equal(parseDailyTime("0:05"), "00:05");
  });

  it("不正な時刻指定は null を返す", () => {
    assert.equal(parseDailyTime("24:00"), null);
    assert.equal(parseDailyTime("12:60"), null);
    assert.equal(parseDailyTime("8時"), null);
    assert.equal(parseDailyTime(""), null);
  });

  it("ローカル日付キーと HH:MM を正しくフォーマットできる", () => {
    const d = new Date(2026, 10, 5, 8, 7, 0);
    assert.equal(formatLocalDateKey(d), "2026-11-05");
    assert.equal(formatLocalTimeHHMM(d), "08:07");
  });
});
