import assert from "node:assert/strict";
import { describe, it } from "node:test";
import {
  buildMonthUsageCsvAttachments,
  buildUsageCsv,
  buildUsageReportComponents,
  calculateP95LatencyMs,
  estimateUsageCostUsd,
  evaluateUsageBudgetAlert,
  formatBudgetBar,
  formatFeatureBreakdown,
  formatForecastAndComparison,
  formatGuildBreakdown,
  formatHealthSummary,
  formatHeavyFeaturesTop3,
  formatHourlyActivity,
  formatLast7DaysChart,
  formatModelSavingsSimulation,
  formatRecent6MonthsTrend,
  formatTokenRatioAndCache,
  formatTopUsers,
  getNextMonthKeyFromStr,
  getPreviousMonthKey,
  isUsageNotifyDue,
  shouldSkipEmptyUsageNotify,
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

  it("ヘビーユーザー Top 5 を回数・トークン順で整形できる", () => {
    const bucket: UsageBucket = {
      requests: 15,
      promptTokens: 5000,
      candidatesTokens: 3000,
      thoughtsTokens: 2000,
      totalTokens: 10000,
      byModel: {},
      byUser: {
        u1: {
          name: "太郎",
          requests: 5,
          promptTokens: 1000,
          candidatesTokens: 500,
          thoughtsTokens: 500,
          totalTokens: 2000,
        },
        u2: {
          name: "花子",
          requests: 10,
          promptTokens: 4000,
          candidatesTokens: 2500,
          thoughtsTokens: 1500,
          totalTokens: 8000,
        },
      },
    };
    const formatted = formatTopUsers(bucket, 5);
    assert.match(formatted, /👑 \*\*花子\*\*: \*\*10回\*\*/);
    assert.match(formatted, /🥈 \*\*太郎\*\*: \*\*5回\*\*/);
  });

  it("機能別内訳を割合と棒グラフ付きで整形できる", () => {
    const bucket: UsageBucket = {
      requests: 10,
      promptTokens: 5000,
      candidatesTokens: 3000,
      thoughtsTokens: 2000,
      totalTokens: 10000,
      byModel: {},
      byFeature: {
        "/ogiri": {
          requests: 6,
          promptTokens: 3000,
          candidatesTokens: 2000,
          thoughtsTokens: 1000,
          totalTokens: 6000,
        },
        "通常会話": {
          requests: 4,
          promptTokens: 2000,
          candidatesTokens: 1000,
          thoughtsTokens: 1000,
          totalTokens: 4000,
        },
      },
    };
    const formatted = formatFeatureBreakdown(bucket, 6);
    assert.match(formatted, /\*\*\/ogiri\*\* `███░░` \*\*60%\*\*/);
    assert.match(formatted, /\*\*通常会話\*\* `██░░░` \*\*40%\*\*/);
  });

  it("日別・機能別の CSV を UTF-8 BOM 付きで正しく生成できる", () => {
    const bucket: UsageBucket = {
      requests: 3,
      promptTokens: 1000,
      candidatesTokens: 500,
      thoughtsTokens: 500,
      totalTokens: 2000,
      byModel: {},
      byFeature: {
        "/ogiri": {
          requests: 3,
          promptTokens: 1000,
          candidatesTokens: 500,
          thoughtsTokens: 500,
          totalTokens: 2000,
        },
      },
    };
    const dailyCsv = buildUsageCsv("daily", {
      daily: [["2026-12-06", bucket]],
    });
    assert.equal(dailyCsv.rowCount, 1);
    assert.ok(dailyCsv.csv.startsWith("\uFEFFdate,requests,"));
    assert.match(dailyCsv.csv, /2026-12-06,3,1000,500,500,2000,/);

    const featureCsv = buildUsageCsv("feature", {
      monthKey: "2026-12",
      monthBucket: bucket,
    });
    assert.equal(featureCsv.rowCount, 1);
    assert.equal(featureCsv.filename, "usage_feature_2026-12.csv");
    assert.match(featureCsv.csv, /2026-12,\/ogiri,3,1000,500,500,2000,100\.0/);
  });

  it("直近7日間の日別推移グラフを7行の棒グラフで生成できる", () => {
    const empty: UsageBucket = {
      requests: 0,
      promptTokens: 0,
      candidatesTokens: 0,
      thoughtsTokens: 0,
      totalTokens: 0,
      byModel: {},
    };
    const chart = formatLast7DaysChart(new Date(2026, 11, 6), (key) =>
      key === "2026-12-06"
        ? { ...empty, requests: 18, totalTokens: 42000 }
        : empty,
    );
    assert.match(chart, /11\/30 ░░░░░░░░/);
    assert.match(chart, /12\/06 ████████  42\.0k \( 18回\)/);
  });

  it("月末着地予測と前月比（増減%）を正しく計算できる", () => {
    const base: UsageBucket = {
      requests: 10,
      promptTokens: 50_000,
      candidatesTokens: 25_000,
      thoughtsTokens: 25_000,
      totalTokens: 100_000,
      byModel: {},
    };
    const prev: UsageBucket = {
      ...base,
      totalTokens: 200_000,
    };
    // 2026年12月（31日間）の15日目 → 100,000 * 31 / 15 = 206,667 → 前月比 +3%
    const text = formatForecastAndComparison({
      bucket: base,
      previousMonthBucket: prev,
      previousMonthKey: "2026-11",
      isCurrentMonth: true,
      now: new Date(2026, 11, 15),
    });
    assert.ok(text);
    assert.match(text, /月末着地予測.*206,667/);
    assert.match(text, /\+3%/);
  });

  it("API 健全性レポート（平均応答・フォールバック率・エラー率）を正しく整形できる", () => {
    const bucket: UsageBucket = {
      requests: 9,
      promptTokens: 0,
      candidatesTokens: 0,
      thoughtsTokens: 0,
      totalTokens: 0,
      byModel: {},
      health: {
        successCount: 9,
        errorCount: 1,
        fallbackCount: 2,
        totalLatencyMs: 22_500, // 平均 2.50秒
      },
    };
    const summary = formatHealthSummary(bucket);
    assert.ok(summary);
    assert.match(summary, /2\.50秒/);
    assert.match(summary, /2回.*22\.2%/);
    assert.match(summary, /1回.*10\.0%/);
  });

  it("サーバー別内訳を割合と棒グラフ付きで整形できる", () => {
    const bucket: UsageBucket = {
      requests: 10,
      promptTokens: 5000,
      candidatesTokens: 3000,
      thoughtsTokens: 2000,
      totalTokens: 10000,
      byModel: {},
      byGuild: {
        g1: {
          name: "A鯖",
          requests: 7,
          promptTokens: 3500,
          candidatesTokens: 2000,
          thoughtsTokens: 1500,
          totalTokens: 7000,
        },
        dm: {
          name: "DM",
          requests: 3,
          promptTokens: 1500,
          candidatesTokens: 1000,
          thoughtsTokens: 500,
          totalTokens: 3000,
        },
      },
    };
    const formatted = formatGuildBreakdown(bucket, 5);
    assert.match(formatted, /\*\*A鯖\*\* `████░` \*\*70%\*\*/);
    assert.match(formatted, /\*\*DM\*\* `██░░░` \*\*30%\*\*/);
  });

  it("時間帯別アクティビティとピーク時間帯を3時間ごとの棒グラフで生成できる", () => {
    const bucket: UsageBucket = {
      requests: 10,
      promptTokens: 0,
      candidatesTokens: 0,
      thoughtsTokens: 0,
      totalTokens: 0,
      byModel: {},
      byHour: {
        "09": 2,
        "21": 5,
        "22": 3,
      },
    };
    const result = formatHourlyActivity(bucket);
    assert.ok(result);
    assert.match(result, /ピーク時間帯.*21時〜24時.*80%/);
    assert.match(result, /21-24 ████████  80% \(  8回\)/);
  });

  it("翌月の YYYY-MM キーを年跨ぎも含めて計算でき、操作ボタンの有効/無効を正しく構築できる", () => {
    assert.equal(getNextMonthKeyFromStr("2026-11"), "2026-12");
    assert.equal(getNextMonthKeyFromStr("2026-12"), "2027-01");

    const now = new Date(2026, 11, 6); // 2026-12
    const currentRows = buildUsageReportComponents("2026-12", now);
    assert.equal(currentRows.length, 1);
    const currentButtons = currentRows[0].toJSON().components as Array<{
      custom_id?: string;
      disabled?: boolean;
    }>;
    assert.equal(currentButtons.length, 3);
    assert.equal(currentButtons[0].custom_id, "usage_nav_2026-11");
    assert.equal(currentButtons[0].disabled, undefined);
    assert.equal(currentButtons[1].custom_id, "usage_nav_2027-01");
    assert.equal(currentButtons[1].disabled, true);
    assert.equal(currentButtons[2].custom_id, "usage_csv_2026-12");

    const pastRows = buildUsageReportComponents("2026-11", now);
    const pastButtons = pastRows[0].toJSON().components as Array<{
      custom_id?: string;
      disabled?: boolean;
    }>;
    assert.equal(pastButtons[0].custom_id, "usage_nav_2026-10");
    assert.equal(pastButtons[1].custom_id, "usage_nav_2026-12");
    assert.equal(pastButtons[1].disabled, false);
    assert.equal(pastButtons[2].custom_id, "usage_csv_2026-11");
  });

  it("月次バックアップ用の日別・機能別 CSV 添付ファイルをデータ有無に応じて生成できる", () => {
    const bucket: UsageBucket = {
      requests: 4,
      promptTokens: 2000,
      candidatesTokens: 1000,
      thoughtsTokens: 500,
      totalTokens: 3500,
      byModel: {},
      byFeature: {
        "/ask": {
          requests: 4,
          promptTokens: 2000,
          candidatesTokens: 1000,
          thoughtsTokens: 500,
          totalTokens: 3500,
        },
      },
    };
    const both = buildMonthUsageCsvAttachments("2026-11", {
      daily: [["2026-11-20", bucket]],
      monthBucket: bucket,
    });
    assert.equal(both.files.length, 2);
    assert.equal(both.files[0].name, "usage_daily_2026-11.csv");
    assert.equal(both.files[1].name, "usage_feature_2026-11.csv");
    assert.deepEqual(both.summaryParts, ["日別推移（1行）", "機能別内訳（1行）"]);

    const emptyBucket: UsageBucket = {
      requests: 0,
      promptTokens: 0,
      candidatesTokens: 0,
      thoughtsTokens: 0,
      totalTokens: 0,
      byModel: {},
    };
    const empty = buildMonthUsageCsvAttachments("2026-10", {
      daily: [],
      monthBucket: emptyBucket,
    });
    assert.equal(empty.files.length, 0);
    assert.deepEqual(empty.summaryParts, []);
  });

  it("利用0件スキップ（skipIfEmpty）を頻度ごとに正しく判定できる", () => {
    const empty: UsageBucket = {
      requests: 0,
      promptTokens: 0,
      candidatesTokens: 0,
      thoughtsTokens: 0,
      totalTokens: 0,
      byModel: {},
    };
    const active: UsageBucket = {
      ...empty,
      requests: 3,
      totalTokens: 1500,
    };
    const dailyCfg: UsageNotifyConfig = {
      id: "ch1",
      targetType: "channel",
      targetId: "ch1",
      frequency: "daily",
      time: "09:00",
      skipIfEmpty: true,
    };
    assert.equal(
      shouldSkipEmptyUsageNotify(dailyCfg, {
        monthBucket: active,
        todayBucket: empty,
      }),
      true,
    );
    assert.equal(
      shouldSkipEmptyUsageNotify(dailyCfg, {
        monthBucket: active,
        todayBucket: active,
      }),
      false,
    );
    assert.equal(
      shouldSkipEmptyUsageNotify(
        { ...dailyCfg, skipIfEmpty: false },
        { monthBucket: empty, todayBucket: empty },
      ),
      false,
    );

    const monthlyCfg: UsageNotifyConfig = {
      ...dailyCfg,
      frequency: "monthly",
      skipIfEmpty: true,
    };
    assert.equal(
      shouldSkipEmptyUsageNotify(monthlyCfg, { monthBucket: empty }),
      true,
    );
    assert.equal(
      shouldSkipEmptyUsageNotify(monthlyCfg, { monthBucket: active }),
      false,
    );
  });

  it("P95 応答時間・最遅リクエスト記録・エラー種別内訳・フォールバック経路を健全性レポートへ整形できる", () => {
    // 20件のサンプル: 100ms..2000ms → P95 は 19番目 (1900ms)
    const samples = Array.from({ length: 20 }, (_, i) => (i + 1) * 100);
    assert.equal(calculateP95LatencyMs(samples), 1900);
    assert.equal(calculateP95LatencyMs([]), undefined);

    const bucket: UsageBucket = {
      requests: 20,
      promptTokens: 10_000,
      candidatesTokens: 5_000,
      thoughtsTokens: 0,
      totalTokens: 15_000,
      byModel: {},
      health: {
        successCount: 20,
        errorCount: 4,
        fallbackCount: 3,
        totalLatencyMs: 24_000,
        maxLatencyMs: 14_800,
        maxLatencyFeature: "/summarize",
        latencySamples: samples,
        errorsByType: {
          rate_limit: 2,
          overloaded: 1,
          timeout: 1,
        },
        fallbackTransitions: {
          "gemini-2.5-pro -> gemini-2.5-flash": 2,
          "gemini-2.5-flash -> gemini-2.5-flash-lite": 1,
        },
      },
    };

    const summary = formatHealthSummary(bucket);
    assert.ok(summary);
    assert.match(summary, /P95 応答.*1\.90秒/);
    assert.match(summary, /最遅記録.*14\.80秒.*\/summarize/);
    assert.match(summary, /429制限 \*\*2回\*\*/);
    assert.match(summary, /503混雑 \*\*1回\*\*/);
    assert.match(summary, /タイムアウト \*\*1回\*\*/);
    assert.match(summary, /gemini-2\.5-pro → gemini-2\.5-flash/);
    assert.ok(summary.length <= 1024);
  });

  it("JPY 月間予算バー・80%/100% アラート判定・重い機能 Top 3・モデル節約試算・入出力比率&キャッシュ率を正しく算出できる", () => {
    // 予算バー & 80% / 100% アラート判定
    const bar18 = formatBudgetBar(1.2, { monthlyBudgetJpy: 1000 }); // ¥180 / ¥1,000 = 18%
    assert.ok(bar18);
    assert.match(bar18, /¥180.*¥1,000.*18%/);

    const proBucket: UsageBucket = {
      requests: 10,
      promptTokens: 800_000,
      candidatesTokens: 400_000,
      thoughtsTokens: 100_000,
      totalTokens: 1_300_000,
      cachedTokens: 200_000,
      byModel: {
        "gemini-2.5-pro": {
          requests: 10,
          promptTokens: 800_000,
          candidatesTokens: 400_000,
          thoughtsTokens: 100_000,
          totalTokens: 1_300_000,
        },
      },
      byFeature: {
        "/summarize": {
          requests: 2,
          promptTokens: 400_000,
          candidatesTokens: 200_000,
          thoughtsTokens: 0,
          totalTokens: 600_000,
        },
        "/ask": {
          requests: 8,
          promptTokens: 400_000,
          candidatesTokens: 200_000,
          thoughtsTokens: 100_000,
          totalTokens: 700_000,
        },
      },
    };
    // Pro コスト: 0.8*1.25 + 0.5*10 = $6.0 -> ¥900
    const alert80 = evaluateUsageBudgetAlert("2026-12", proBucket, {
      monthlyBudgetJpy: 1000,
    });
    assert.equal(alert80?.level, 80);

    const alert100 = evaluateUsageBudgetAlert("2026-12", proBucket, {
      monthlyBudgetJpy: 800,
    });
    assert.equal(alert100?.level, 100);

    // すでに通知済みの月は重複しない
    const dupAlert = evaluateUsageBudgetAlert("2026-12", proBucket, {
      monthlyBudgetJpy: 1000,
      alertedMonth80: "2026-12",
    });
    assert.equal(dupAlert, null);

    // 1回あたり重い機能 Top 3 (/summarize = 300,000/回 > /ask = 87,500/回)
    const heavy = formatHeavyFeaturesTop3(proBucket);
    assert.ok(heavy);
    assert.match(heavy, /1\. \*\*\/summarize\*\*.*300,000/);

    // モデル節約試算 (Pro -> Flash で大きく節約可能)
    const savings = formatModelSavingsSimulation(proBucket);
    assert.ok(savings);
    assert.match(savings, /Flash 系に寄せると/);

    // 入出力比率 & キャッシュヒット率 (200k / 800k = 25.0%)
    const ratio = formatTokenRatioAndCache(proBucket);
    assert.ok(ratio);
    assert.match(ratio, /入力 \*\*62%\*\*/);
    assert.match(ratio, /キャッシュヒット率.*25\.0%/);
  });

  it("直近6ヶ月トレンドのミニスパークラインを年跨ぎ含めて正しく生成できる", () => {
    const empty: UsageBucket = {
      requests: 0,
      promptTokens: 0,
      candidatesTokens: 0,
      thoughtsTokens: 0,
      totalTokens: 0,
      byModel: {},
    };
    const data: Record<string, UsageBucket> = {
      "2025-10": { ...empty, requests: 5, totalTokens: 100_000 },
      "2025-11": { ...empty, requests: 10, totalTokens: 300_000 },
      "2025-12": { ...empty, requests: 15, totalTokens: 600_000 },
      "2026-01": { ...empty, requests: 8, totalTokens: 200_000 },
      "2026-02": { ...empty, requests: 0, totalTokens: 0 },
      "2026-03": { ...empty, requests: 20, totalTokens: 1_000_000 },
    };

    const trend = formatRecent6MonthsTrend("2026-03", (k) => data[k] ?? empty);
    assert.ok(trend);
    assert.match(trend, /2025-10〜03/);
    assert.match(trend, /`[▁▂▃▄▅▆▇█·]{6}`/);
    assert.match(trend, /2\.2M/);
    assert.match(trend, /58回/);
    assert.match(trend, /ピーク \*\*3月\*\*/);

    // すべて 0 の場合は undefined
    assert.equal(formatRecent6MonthsTrend("2026-03", () => empty), undefined);
  });
});
