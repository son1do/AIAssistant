import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  estimateUsageCostUsd,
  getPreviousMonthKey,
  isUsageNotifyDue,
} from "../src/discord/usage.js";
import type { UsageBucket, UsageNotifyConfig } from "../src/state.js";

describe("usage helpers", () => {
  it("前月の YYYY-MM キーを年跨ぎも含めて正しく計算できる", () => {
    assert.equal(getPreviousMonthKey(new Date(2026, 11, 1)), "2026-11");
    assert.equal(getPreviousMonthKey(new Date(2026, 0, 1)), "2025-12");
  });

  it("モデル別の概算コスト（USD）を正しく計算できる", () => {
    const bucket: UsageBucket = {
      requests: 2,
      promptTokens: 1_000_000,
      candidatesTokens: 500_000,
      thoughtsTokens: 500_000,
      totalTokens: 2_000_000,
      byModel: {
        "gemini-4-hydrogen": {
          requests: 2,
          promptTokens: 1_000_000,
          candidatesTokens: 500_000,
          thoughtsTokens: 500_000,
          totalTokens: 2_000_000,
        },
      },
    };
    // 1M * 0.15 + (0.5M + 0.5M) * 0.60 = 0.75
    assert.ok(Math.abs(estimateUsageCostUsd(bucket) - 0.75) < 1e-9);
  });

  it("毎月1日・毎週月曜・毎日の通知タイミング判定が正しく動く", () => {
    const monthlyCfg: UsageNotifyConfig = {
      id: "ch1",
      targetType: "channel",
      targetId: "ch1",
      frequency: "monthly",
      time: "09:00",
    };
    assert.equal(isUsageNotifyDue(monthlyCfg, new Date(2026, 11, 1, 9, 0)), true);
    assert.equal(isUsageNotifyDue(monthlyCfg, new Date(2026, 11, 2, 9, 0)), false);
    assert.equal(isUsageNotifyDue(monthlyCfg, new Date(2026, 11, 1, 9, 1)), false);
    assert.equal(
      isUsageNotifyDue(
        { ...monthlyCfg, lastSentDate: "2026-12-01" },
        new Date(2026, 11, 1, 9, 0),
      ),
      false,
    );

    const weeklyCfg: UsageNotifyConfig = {
      ...monthlyCfg,
      frequency: "weekly",
    };
    // 2026-12-07 は月曜日
    assert.equal(isUsageNotifyDue(weeklyCfg, new Date(2026, 11, 7, 9, 0)), true);
    // 2026-12-06 は日曜日
    assert.equal(isUsageNotifyDue(weeklyCfg, new Date(2026, 11, 6, 9, 0)), false);
  });
});
