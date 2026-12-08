import { registerInterval } from "./schedulerRegistry.js";
import {
  MessageFlags,
  ActionRowBuilder,
  AttachmentBuilder,
  ButtonBuilder,
  ButtonStyle,
  EmbedBuilder,
  type ButtonInteraction,
  type Client,
} from "discord.js";
import { generateUsageSummaryComment } from "../gemini.js";
import {
  getAllDailyUsage,
  getAllUsageNotifies,
  getDailyUsage,
  getGeminiBillingConfig,
  getMonthlyUsage,
  getUsageBudgetConfig,
  markUsageBudgetAlerted,
  markUsageNotifySent,
  setGeminiBillingConfig,
  type UsageBucket,
  type UsageBudgetConfig,
  type UsageCounter,
  type UsageNotifyConfig,
  type UsageNotifyFrequency,
} from "../state.js";
import { resolveBotOwnerIdSync } from "./adminGuard.js";
import {
  formatLocalDateKey,
  formatLocalTimeHHMM,
} from "./digestTime.js";

const CHECK_INTERVAL_MS = 30_000;
const USD_TO_JPY = 150;

export const USAGE_FREQUENCY_LABELS: Record<UsageNotifyFrequency, string> = {
  monthly: "毎月 1 日（先月レポート）",
  weekly: "毎週 月曜日（今月累計）",
  daily: "毎日（今日＋今月累計）",
};

interface ModelPricing {
  inputPerMillion: number;
  outputPerMillion: number;
}

function getModelPricing(model: string): ModelPricing {
  const lower = model.toLowerCase();
  if (lower.includes("lite")) {
    return { inputPerMillion: 0.075, outputPerMillion: 0.3 };
  }
  if (lower.includes("pro") || lower.includes("argon")) {
    return { inputPerMillion: 1.25, outputPerMillion: 10.0 };
  }
  // Flash / Hydrogen 系の標準目安レート（USD / 1M tokens）
  return { inputPerMillion: 0.15, outputPerMillion: 0.6 };
}

export function estimateCounterCostUsd(
  model: string,
  counter: UsageCounter,
): number {
  const pricing = getModelPricing(model);
  const outputTokens = counter.candidatesTokens + counter.thoughtsTokens;
  return (
    (counter.promptTokens / 1_000_000) * pricing.inputPerMillion +
    (outputTokens / 1_000_000) * pricing.outputPerMillion
  );
}

export function estimateUsageCostUsd(bucket: UsageBucket): number {
  const entries = Object.entries(bucket.byModel);
  if (entries.length === 0) {
    return estimateCounterCostUsd("default", bucket);
  }
  let total = 0;
  for (const [model, counter] of entries) {
    total += estimateCounterCostUsd(model, counter);
  }
  return total;
}

export function formatCostSummary(usd: number): string {
  const jpy = Math.round(usd * USD_TO_JPY);
  return `$${usd.toFixed(4)}（約 ¥${jpy.toLocaleString("ja-JP")}）`;
}

export function formatBudgetBar(
  costUsd: number,
  budget?: UsageBudgetConfig,
): string | undefined {
  if (!budget || budget.monthlyBudgetJpy <= 0) return undefined;
  const jpy = Math.round(costUsd * USD_TO_JPY);
  const ratio = jpy / budget.monthlyBudgetJpy;
  const pct = Math.round(ratio * 100);
  const filled = Math.max(
    jpy > 0 ? 1 : 0,
    Math.min(10, Math.round(Math.min(1, ratio) * 10)),
  );
  const bar = `${"█".repeat(filled)}${"░".repeat(10 - filled)}`;
  const statusTag =
    pct >= 100 ? " 🚨超過" : pct >= 80 ? " ⚠️80%超" : "";
  return `💴 **月間予算**: **¥${jpy.toLocaleString("ja-JP")}** / ¥${budget.monthlyBudgetJpy.toLocaleString("ja-JP")} \`[${bar} ${pct}%]\`${statusTag}`;
}

export function formatHeavyFeaturesTop3(bucket: UsageBucket): string | undefined {
  const entries = Object.entries(bucket.byFeature ?? {})
    .filter(([, c]) => c.requests > 0 && c.totalTokens > 0)
    .map(([feature, c]) => ({
      feature,
      requests: c.requests,
      avgTokens: Math.round(c.totalTokens / c.requests),
      avgCostJpy:
        (estimateCounterCostUsd("default", c) / c.requests) * USD_TO_JPY,
    }))
    .sort((a, b) => b.avgTokens - a.avgTokens)
    .slice(0, 3);

  if (entries.length === 0) return undefined;
  return [
    "🏋️ **1回あたり重い機能 Top 3**:",
    ...entries.map(
      (e, i) =>
        `${i + 1}. **${e.feature}** — 平均 **${e.avgTokens.toLocaleString("ja-JP")}** tokens/回（約 ¥${e.avgCostJpy.toFixed(2)}/回・${e.requests}回）`,
    ),
  ].join("\n");
}

export function formatModelSavingsSimulation(
  bucket: UsageBucket,
): string | undefined {
  if (bucket.requests <= 0 || bucket.totalTokens <= 0) return undefined;
  const actualUsd = estimateUsageCostUsd(bucket);
  const flashUsd = estimateCounterCostUsd("flash", bucket);
  const savingsUsd = actualUsd - flashUsd;
  if (savingsUsd >= 0.0005) {
    const savingsJpy = Math.round(savingsUsd * USD_TO_JPY);
    return `💡 **モデル節約試算**: Flash 系に寄せると今月あと **-$${savingsUsd.toFixed(4)}（約 ¥${savingsJpy.toLocaleString("ja-JP")}）** 節約可能`;
  }
  return "✅ **モデル節約試算**: すでに高コスパな Flash / Lite 中心で運用中！";
}

export function formatTokenRatioAndCache(
  bucket: UsageBucket,
): string | undefined {
  const input = bucket.promptTokens;
  const output = bucket.candidatesTokens + bucket.thoughtsTokens;
  const sum = input + output;
  if (sum <= 0) return undefined;

  const inPct = Math.round((input / sum) * 100);
  const outPct = 100 - inPct;
  const filled = Math.max(
    input > 0 ? 1 : 0,
    Math.min(10, Math.round((input / sum) * 10)),
  );
  const bar = `${"█".repeat(filled)}${"░".repeat(10 - filled)}`;
  const thoughtPct =
    output > 0 && bucket.thoughtsTokens > 0
      ? `（うち思考 ${Math.round((bucket.thoughtsTokens / sum) * 100)}%）`
      : "";

  const cached = bucket.cachedTokens ?? 0;
  const cacheRate =
    input > 0 && cached > 0 ? ((cached / input) * 100).toFixed(1) : "0.0";
  const cacheLine =
    cached > 0
      ? `⚡ **キャッシュヒット率**: **${cacheRate}%**（${formatCompactTokens(cached)} tokens 再利用）`
      : `⚡ **キャッシュヒット率**: **0.0%**`;

  return [
    `⚖️ **入出力比率**: 入力 **${inPct}%** \`${bar}\` 出力 **${outPct}%**${thoughtPct}`,
    cacheLine,
  ].join("\n");
}

export function evaluateUsageBudgetAlert(
  monthKey: string,
  bucket: UsageBucket,
  budget?: UsageBudgetConfig,
): { level: 80 | 100; currentJpy: number; budgetJpy: number; pct: number } | null {
  if (!budget || budget.monthlyBudgetJpy <= 0) return null;
  const currentJpy = Math.round(estimateUsageCostUsd(bucket) * USD_TO_JPY);
  const pct = Math.round((currentJpy / budget.monthlyBudgetJpy) * 100);
  if (pct >= 100 && budget.alertedMonth100 !== monthKey) {
    return { level: 100, currentJpy, budgetJpy: budget.monthlyBudgetJpy, pct };
  }
  if (pct >= 80 && budget.alertedMonth80 !== monthKey) {
    return { level: 80, currentJpy, budgetJpy: budget.monthlyBudgetJpy, pct };
  }
  return null;
}

export type UsageExportType = "daily" | "monthly" | "feature";

function escapeCsvCell(value: string | number): string {
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function buildUsageCsv(
  type: UsageExportType,
  options: {
    daily?: Array<[string, UsageBucket]>;
    monthly?: Array<[string, UsageBucket]>;
    monthKey?: string;
    monthBucket?: UsageBucket;
  },
): { filename: string; csv: string; rowCount: number } {
  const lines: string[] = [];
  let filename = "usage.csv";
  let rowCount = 0;

  if (type === "daily") {
    const filtered = options.monthKey
      ? (options.daily ?? []).filter(([dateKey]) =>
          dateKey.startsWith(`${options.monthKey}-`),
        )
      : (options.daily ?? []);
    filename = options.monthKey
      ? `usage_daily_${options.monthKey}.csv`
      : "usage_daily.csv";
    lines.push(
      "date,requests,prompt_tokens,candidates_tokens,thoughts_tokens,total_tokens,estimated_cost_usd",
    );
    for (const [dateKey, b] of filtered) {
      lines.push(
        [
          dateKey,
          b.requests,
          b.promptTokens,
          b.candidatesTokens,
          b.thoughtsTokens,
          b.totalTokens,
          estimateUsageCostUsd(b).toFixed(6),
        ]
          .map(escapeCsvCell)
          .join(","),
      );
      rowCount += 1;
    }
  } else if (type === "monthly") {
    filename = "usage_monthly.csv";
    lines.push(
      "month,requests,prompt_tokens,candidates_tokens,thoughts_tokens,total_tokens,estimated_cost_usd",
    );
    for (const [mKey, b] of options.monthly ?? []) {
      lines.push(
        [
          mKey,
          b.requests,
          b.promptTokens,
          b.candidatesTokens,
          b.thoughtsTokens,
          b.totalTokens,
          estimateUsageCostUsd(b).toFixed(6),
        ]
          .map(escapeCsvCell)
          .join(","),
      );
      rowCount += 1;
    }
  } else {
    const monthKey = options.monthKey ?? "unknown";
    filename = `usage_feature_${monthKey}.csv`;
    lines.push(
      "month,feature,requests,prompt_tokens,candidates_tokens,thoughts_tokens,total_tokens,share_percent",
    );
    const entries = Object.entries(options.monthBucket?.byFeature ?? {}).sort(
      ([, a], [, b]) => b.totalTokens - a.totalTokens || b.requests - a.requests,
    );
    const totalTokens = entries.reduce((sum, [, c]) => sum + c.totalTokens, 0);
    for (const [feature, c] of entries) {
      const sharePct =
        totalTokens > 0 ? ((c.totalTokens / totalTokens) * 100).toFixed(1) : "0.0";
      lines.push(
        [
          monthKey,
          feature,
          c.requests,
          c.promptTokens,
          c.candidatesTokens,
          c.thoughtsTokens,
          c.totalTokens,
          sharePct,
        ]
          .map(escapeCsvCell)
          .join(","),
      );
      rowCount += 1;
    }
  }

  // Excel で日本語が文字化けしないよう UTF-8 BOM を先頭に付与
  return {
    filename,
    csv: `\uFEFF${lines.join("\r\n")}\r\n`,
    rowCount,
  };
}

export function formatMonthKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

export function getPreviousMonthKey(date: Date): string {
  const prev = new Date(date.getFullYear(), date.getMonth() - 1, 1);
  return formatMonthKey(prev);
}

const SPARKLINE_BLOCKS = ["▁", "▂", "▃", "▄", "▅", "▆", "▇", "█"] as const;

export function formatRecent6MonthsTrend(
  targetMonthKey: string,
  getMonth: (monthKey: string) => UsageBucket = getMonthlyUsage,
): string | undefined {
  const m = /^(\d{4})-(\d{2})$/.exec(targetMonthKey);
  if (!m) return undefined;
  const endYear = Number(m[1]);
  const endMonth = Number(m[2]); // 1-12
  if (endMonth < 1 || endMonth > 12) return undefined;

  const months: Array<{ key: string; label: string; tokens: number; requests: number }> =
    [];
  for (let offset = 5; offset >= 0; offset--) {
    const d = new Date(endYear, endMonth - 1 - offset, 1);
    const key = formatMonthKey(d);
    const b = getMonth(key);
    months.push({
      key,
      label: `${d.getMonth() + 1}月`,
      tokens: b.totalTokens,
      requests: b.requests,
    });
  }

  const totalTokens = months.reduce((sum, x) => sum + x.tokens, 0);
  const totalRequests = months.reduce((sum, x) => sum + x.requests, 0);
  if (totalTokens <= 0 && totalRequests <= 0) return undefined;

  const useTokens = totalTokens > 0;
  const values = months.map((x) => (useTokens ? x.tokens : x.requests));
  const maxVal = Math.max(...values, 1);

  const spark = values
    .map((v) => {
      if (v <= 0) return "·";
      const idx = Math.min(
        SPARKLINE_BLOCKS.length - 1,
        Math.floor((v / maxVal) * (SPARKLINE_BLOCKS.length - 1)),
      );
      return SPARKLINE_BLOCKS[idx];
    })
    .join("");

  let peak = months[0];
  for (const item of months) {
    const cur = useTokens ? item.tokens : item.requests;
    const best = useTokens ? peak.tokens : peak.requests;
    if (cur > best) peak = item;
  }

  const startKey = months[0].key;
  const endShort = months[months.length - 1].key.slice(5);
  return `📉 **直近6ヶ月トレンド (${startKey}〜${endShort})**: \`${spark}\`（6ヶ月計 **${formatCompactTokens(totalTokens)}** tokens / **${totalRequests.toLocaleString("ja-JP")}回**・ピーク **${peak.label}**）`;
}

export function getPreviousMonthKeyFromStr(monthKey: string): string {
  const [yStr, mStr] = monthKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return monthKey;
  return getPreviousMonthKey(new Date(y, m - 1, 1));
}

export function getNextMonthKeyFromStr(monthKey: string): string {
  const [yStr, mStr] = monthKey.split("-");
  const y = Number(yStr);
  const m = Number(mStr);
  if (!Number.isFinite(y) || !Number.isFinite(m)) return monthKey;
  return formatMonthKey(new Date(y, m, 1));
}

export function formatForecastAndComparison(options: {
  bucket: UsageBucket;
  previousMonthBucket: UsageBucket;
  previousMonthKey: string;
  isCurrentMonth: boolean;
  now?: Date;
}): string | undefined {
  const {
    bucket,
    previousMonthBucket,
    previousMonthKey,
    isCurrentMonth,
    now = new Date(),
  } = options;
  if (bucket.requests === 0 && previousMonthBucket.requests === 0) {
    return undefined;
  }

  const lines: string[] = [];
  let compareTargetTokens = bucket.totalTokens;

  if (isCurrentMonth && bucket.requests > 0) {
    const elapsedDays = Math.max(1, now.getDate());
    const daysInMonth = new Date(
      now.getFullYear(),
      now.getMonth() + 1,
      0,
    ).getDate();
    const scale = daysInMonth / elapsedDays;
    const projectedTokens = Math.round(bucket.totalTokens * scale);
    const projectedRequests = Math.round(bucket.requests * scale);
    const projectedCostUsd = estimateUsageCostUsd(bucket) * scale;
    compareTargetTokens = projectedTokens;

    lines.push(
      `🔮 **月末着地予測**: 約 **${projectedTokens.toLocaleString("ja-JP")}** tokens / 約 **${projectedRequests.toLocaleString("ja-JP")}回**（目安 **${formatCostSummary(projectedCostUsd)}**）`,
    );
  }

  if (previousMonthBucket.totalTokens > 0) {
    const diffPct = Math.round(
      ((compareTargetTokens - previousMonthBucket.totalTokens) /
        previousMonthBucket.totalTokens) *
        100,
    );
    const sign = diffPct >= 0 ? "+" : "";
    const basisNote = isCurrentMonth ? "予測ペース比・" : "";
    lines.push(
      `📊 **前月比 (${previousMonthKey})**: **${sign}${diffPct}%**（${basisNote}前月 ${previousMonthBucket.totalTokens.toLocaleString("ja-JP")} tokens）`,
    );
  } else {
    lines.push(`📊 **前月比 (${previousMonthKey})**: 前月データなし`);
  }

  return lines.join("\n");
}

export function formatModelBreakdown(
  bucket: UsageBucket,
  limit = 6,
): string {
  const entries = Object.entries(bucket.byModel).sort(
    ([, a], [, b]) => b.totalTokens - a.totalTokens || b.requests - a.requests,
  );
  if (entries.length === 0) return "記録なし";
  return entries
    .slice(0, limit)
    .map(([model, c]) => {
      const cost = estimateCounterCostUsd(model, c);
      return `• \`${model}\`: **${c.requests.toLocaleString("ja-JP")}回** / **${c.totalTokens.toLocaleString("ja-JP")}** tokens（$${cost.toFixed(4)}）`;
    })
    .join("\n");
}

export function formatFeatureBreakdown(
  bucket: UsageBucket,
  limit = 6,
): string {
  const entries = Object.entries(bucket.byFeature ?? {}).sort(
    ([, a], [, b]) => b.totalTokens - a.totalTokens || b.requests - a.requests,
  );
  if (entries.length === 0) return "記録なし";
  const totalTokens = entries.reduce((sum, [, c]) => sum + c.totalTokens, 0);
  const totalRequests = entries.reduce((sum, [, c]) => sum + c.requests, 0);

  return entries
    .slice(0, limit)
    .map(([feature, c]) => {
      const ratio =
        totalTokens > 0
          ? c.totalTokens / totalTokens
          : totalRequests > 0
            ? c.requests / totalRequests
            : 0;
      const pct = Math.round(ratio * 100);
      const filled = Math.max(ratio > 0 ? 1 : 0, Math.min(5, Math.round(ratio * 5)));
      const bar = `${"█".repeat(filled)}${"░".repeat(5 - filled)}`;
      return `• **${feature}** \`${bar}\` **${pct}%**（${c.requests.toLocaleString("ja-JP")}回 / ${c.totalTokens.toLocaleString("ja-JP")} tokens）`;
    })
    .join("\n");
}

function formatCompactTokens(tokens: number): string {
  if (tokens >= 1_000_000) return `${(tokens / 1_000_000).toFixed(1)}M`;
  if (tokens >= 1_000) return `${(tokens / 1_000).toFixed(1)}k`;
  return String(tokens);
}

export function formatLast7DaysChart(
  now = new Date(),
  lookup: (dateKey: string) => UsageBucket = getDailyUsage,
): string {
  const days: Array<{ label: string; requests: number; totalTokens: number }> =
    [];
  for (let offset = 6; offset >= 0; offset--) {
    const d = new Date(now.getFullYear(), now.getMonth(), now.getDate() - offset);
    const key = formatLocalDateKey(d);
    const bucket = lookup(key);
    const mm = String(d.getMonth() + 1).padStart(2, "0");
    const dd = String(d.getDate()).padStart(2, "0");
    days.push({
      label: `${mm}/${dd}`,
      requests: bucket.requests,
      totalTokens: bucket.totalTokens,
    });
  }

  const maxTokens = Math.max(...days.map((d) => d.totalTokens), 0);
  const maxRequests = Math.max(...days.map((d) => d.requests), 0);

  const lines = days.map((d) => {
    const ratio =
      maxTokens > 0
        ? d.totalTokens / maxTokens
        : maxRequests > 0
          ? d.requests / maxRequests
          : 0;
    const filled = Math.max(
      ratio > 0 ? 1 : 0,
      Math.min(8, Math.round(ratio * 8)),
    );
    const bar = `${"█".repeat(filled)}${"░".repeat(8 - filled)}`;
    const tokStr = formatCompactTokens(d.totalTokens).padStart(6, " ");
    const reqStr = String(d.requests).padStart(3, " ");
    return `${d.label} ${bar} ${tokStr} (${reqStr}回)`;
  });

  return `\`\`\`text\n${lines.join("\n")}\n\`\`\``;
}

export function formatHourlyActivity(bucket: UsageBucket): string | undefined {
  const byHour = bucket.byHour;
  if (!byHour) return undefined;

  const slots: Array<{
    start: number;
    end: number;
    label: string;
    count: number;
  }> = [];
  for (let start = 0; start < 24; start += 3) {
    let count = 0;
    for (let h = start; h < start + 3; h++) {
      const key = String(h).padStart(2, "0");
      count += byHour[key] ?? 0;
    }
    const end = start + 3;
    const label = `${String(start).padStart(2, "0")}-${String(end).padStart(2, "0")}`;
    slots.push({ start, end, label, count });
  }

  const total = slots.reduce((sum, s) => sum + s.count, 0);
  if (total <= 0) return undefined;

  const maxCount = Math.max(...slots.map((s) => s.count), 1);
  const peak = [...slots].sort((a, b) => b.count - a.count)[0];
  const peakPct = Math.round((peak.count / total) * 100);

  const lines = slots.map((s) => {
    const ratio = s.count / maxCount;
    const pct = Math.round((s.count / total) * 100);
    const filled = Math.max(
      s.count > 0 ? 1 : 0,
      Math.min(8, Math.round(ratio * 8)),
    );
    const bar = `${"█".repeat(filled)}${"░".repeat(8 - filled)}`;
    const pctStr = `${pct}%`.padStart(4, " ");
    const cntStr = String(s.count).padStart(3, " ");
    return `${s.label} ${bar} ${pctStr} (${cntStr}回)`;
  });

  return [
    `🔥 **ピーク時間帯**: **${peak.start}時〜${peak.end}時**（${peakPct}% / ${peak.count.toLocaleString("ja-JP")}回）`,
    `\`\`\`text\n${lines.join("\n")}\n\`\`\``,
  ].join("\n");
}

export function calculateP95LatencyMs(samples?: number[]): number | undefined {
  if (!samples || samples.length === 0) return undefined;
  const sorted = [...samples]
    .filter((v) => Number.isFinite(v) && v >= 0)
    .sort((a, b) => a - b);
  if (sorted.length === 0) return undefined;
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return sorted[idx];
}

const ERROR_KIND_LABELS: Record<string, string> = {
  rate_limit: "429制限",
  overloaded: "503混雑",
  timeout: "タイムアウト",
  other: "その他",
};

export function formatHealthSummary(bucket: UsageBucket): string | undefined {
  const h = bucket.health;
  if (!h) return undefined;
  const totalAttempts = h.successCount + h.errorCount;
  if (totalAttempts <= 0) return undefined;

  const avgSec =
    h.successCount > 0
      ? `${(h.totalLatencyMs / h.successCount / 1000).toFixed(2)}秒`
      : "-";
  const fallbackRate =
    h.successCount > 0
      ? ((h.fallbackCount / h.successCount) * 100).toFixed(1)
      : "0.0";
  const errorRate = ((h.errorCount / totalAttempts) * 100).toFixed(1);

  const lines: string[] = [
    [
      `⚡ **平均応答時間**: **${avgSec}**`,
      `🔄 **フォールバック**: **${h.fallbackCount}回**（${fallbackRate}%）`,
      `❌ **エラー**: **${h.errorCount}回**（エラー率 ${errorRate}%）`,
    ].join("　｜　"),
  ];

  // P95 応答時間 & 最遅リクエスト記録
  const p95Ms = calculateP95LatencyMs(h.latencySamples);
  const perfParts: string[] = [];
  if (p95Ms !== undefined) {
    perfParts.push(`📈 **P95 応答**: **${(p95Ms / 1000).toFixed(2)}秒**`);
  }
  if (typeof h.maxLatencyMs === "number" && h.maxLatencyMs > 0) {
    const featNote = h.maxLatencyFeature ? `（${h.maxLatencyFeature}）` : "";
    perfParts.push(
      `🐢 **最遅記録**: **${(h.maxLatencyMs / 1000).toFixed(2)}秒**${featNote}`,
    );
  }
  if (perfParts.length > 0) {
    lines.push(perfParts.join("　｜　"));
  }

  // エラー種別内訳
  const errEntries = Object.entries(h.errorsByType ?? {}).filter(
    ([, cnt]) => typeof cnt === "number" && cnt > 0,
  ) as Array<[string, number]>;
  if (errEntries.length > 0) {
    errEntries.sort((a, b) => b[1] - a[1]);
    const errText = errEntries
      .map(([kind, cnt]) => `${ERROR_KIND_LABELS[kind] ?? kind} **${cnt}回**`)
      .join(" / ");
    lines.push(`🚨 **エラー内訳**: ${errText}`);
  }

  // 自動フォールバック遷移履歴（上位3件）
  const fbEntries = Object.entries(h.fallbackTransitions ?? {})
    .filter(([, cnt]) => typeof cnt === "number" && cnt > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  if (fbEntries.length > 0) {
    const fbText = fbEntries
      .map(([route, cnt]) => `\`${route.replace(" -> ", " → ")}\` (**${cnt}回**)`)
      .join(" / ");
    lines.push(`🔀 **フォールバック経路**: ${fbText}`);
  }

  return lines.join("\n").slice(0, 1024);
}

export function formatGuildBreakdown(
  bucket: UsageBucket,
  limit = 5,
): string {
  const entries = Object.values(bucket.byGuild ?? {}).sort(
    (a, b) => b.totalTokens - a.totalTokens || b.requests - a.requests,
  );
  if (entries.length === 0) return "記録なし";
  const totalTokens = entries.reduce((sum, c) => sum + c.totalTokens, 0);
  const totalRequests = entries.reduce((sum, c) => sum + c.requests, 0);

  return entries
    .slice(0, limit)
    .map((g) => {
      const ratio =
        totalTokens > 0
          ? g.totalTokens / totalTokens
          : totalRequests > 0
            ? g.requests / totalRequests
            : 0;
      const pct = Math.round(ratio * 100);
      const filled = Math.max(
        ratio > 0 ? 1 : 0,
        Math.min(5, Math.round(ratio * 5)),
      );
      const bar = `${"█".repeat(filled)}${"░".repeat(5 - filled)}`;
      return `• **${g.name}** \`${bar}\` **${pct}%**（${g.requests.toLocaleString("ja-JP")}回 / ${g.totalTokens.toLocaleString("ja-JP")} tokens）`;
    })
    .join("\n");
}

export function formatTopUsers(bucket: UsageBucket, limit = 5): string {
  const entries = Object.values(bucket.byUser ?? {}).sort(
    (a, b) => b.requests - a.requests || b.totalTokens - a.totalTokens,
  );
  if (entries.length === 0) return "記録なし";
  const medals = ["👑", "🥈", "🥉"];
  return entries
    .slice(0, limit)
    .map((u, idx) => {
      const badge = medals[idx] ?? `${idx + 1}位`;
      return `${badge} **${u.name}**: **${u.requests.toLocaleString("ja-JP")}回**（${u.totalTokens.toLocaleString("ja-JP")} tokens）`;
    })
    .join("\n");
}

export async function generateUsageAiComment(
  periodLabel: string,
  bucket: UsageBucket,
): Promise<string | undefined> {
  if (bucket.requests <= 0) return undefined;
  try {
    const topFeatures = Object.entries(bucket.byFeature ?? {})
      .sort(([, a], [, b]) => b.totalTokens - a.totalTokens)
      .slice(0, 3)
      .map(([name, c]) => `${name} (${c.requests}回 / ${c.totalTokens} tokens)`)
      .join(", ");
    const topUsers = Object.values(bucket.byUser ?? {})
      .sort((a, b) => b.requests - a.requests || b.totalTokens - a.totalTokens)
      .slice(0, 3)
      .map((u) => `${u.name} (${u.requests}回 / ${u.totalTokens} tokens)`)
      .join(", ");

    const summary = [
      `合計リクエスト: ${bucket.requests}回`,
      `合計トークン: ${bucket.totalTokens} tokens`,
      `人気機能Top3: ${topFeatures || "記録なし"}`,
      `ヘビーユーザーTop3: ${topUsers || "記録なし"}`,
    ].join("\n");

    const comment = await generateUsageSummaryComment(periodLabel, summary);
    return comment || undefined;
  } catch (error) {
    console.error("[Usage] AI総評の生成に失敗しました:", error);
    return undefined;
  }
}

export function buildUsageReportEmbed(options: {
  title: string;
  periodLabel: string;
  bucket: UsageBucket;
  todayBucket?: UsageBucket;
  todayLabel?: string;
  forecastText?: string;
  sixMonthTrend?: string;
  recentDailyChart?: string;
  aiComment?: string;
  footer?: string;
}): EmbedBuilder {
  const {
    title,
    periodLabel,
    bucket,
    todayBucket,
    todayLabel,
    forecastText,
    sixMonthTrend,
    recentDailyChart,
    aiComment,
    footer,
  } = options;
  const costUsd = estimateUsageCostUsd(bucket);
  const todayCostUsd = todayBucket ? estimateUsageCostUsd(todayBucket) : undefined;

  const requestCardValue =
    todayBucket && todayLabel
      ? `**${bucket.requests.toLocaleString("ja-JP")} 回**\n今日 (${todayLabel.slice(5)}): **${todayBucket.requests.toLocaleString("ja-JP")} 回**`
      : `**${bucket.requests.toLocaleString("ja-JP")} 回**`;

  const tokenCardValue = [
    `**${bucket.totalTokens.toLocaleString("ja-JP")}**`,
    `入 ${formatCompactTokens(bucket.promptTokens)} / 出 ${formatCompactTokens(bucket.candidatesTokens)} / 思 ${formatCompactTokens(bucket.thoughtsTokens)}`,
  ].join("\n");

  const budget = getUsageBudgetConfig();
  const budgetPctNote =
    budget && budget.monthlyBudgetJpy > 0
      ? `\n予算進捗: **${Math.round((Math.round(costUsd * USD_TO_JPY) / budget.monthlyBudgetJpy) * 100)}%**（上限 ¥${budget.monthlyBudgetJpy.toLocaleString("ja-JP")}）`
      : "";
  const costCardValue =
    todayCostUsd !== undefined
      ? `**${formatCostSummary(costUsd)}**\n今日: ${formatCostSummary(todayCostUsd)}${budgetPctNote}`
      : `**${formatCostSummary(costUsd)}**${budgetPctNote}`;

  const embed = new EmbedBuilder()
    .setColor(0x4285f4)
    .setTitle(title)
    .setDescription(
      [
        `📅 **対象期間**: **${periodLabel}**`,
        "_※ 概算コストは従量課金換算の目安です（無料枠利用時は ¥0）_",
      ].join("\n"),
    )
    .addFields(
      {
        name: "📨 リクエスト",
        value: requestCardValue,
        inline: true,
      },
      {
        name: "🪙 合計トークン",
        value: tokenCardValue,
        inline: true,
      },
      {
        name: "💰 概算コスト",
        value: costCardValue,
        inline: true,
      },
    );

  const resolvedSixMonthTrend =
    sixMonthTrend ??
    (() => {
      const m = /^(\d{4}-\d{2})/.exec(periodLabel);
      return m ? formatRecent6MonthsTrend(m[1]) : undefined;
    })();
  const trendLines = [forecastText, resolvedSixMonthTrend].filter(
    (x): x is string => Boolean(x),
  );
  if (trendLines.length > 0) {
    embed.addFields({
      name: "🔮 着地予測 ＆ トレンド",
      value: trendLines.join("\n").slice(0, 1020),
    });
  }

  if (recentDailyChart) {
    embed.addFields({
      name: "📈 直近 7 日間の日別推移",
      value: recentDailyChart.slice(0, 1020),
    });
  }

  embed.addFields(
    {
      name: "🌐 サーバー別内訳（Top 5）",
      value: formatGuildBreakdown(bucket, 5).slice(0, 1020),
    },
    {
      name: "📊 機能別内訳（Top 6）",
      value: formatFeatureBreakdown(bucket, 6).slice(0, 1020),
    },
    {
      name: "🤖 モデル別内訳",
      value: formatModelBreakdown(bucket).slice(0, 1020),
    },
    {
      name: "👥 ヘビーユーザー Top 5",
      value: formatTopUsers(bucket, 5).slice(0, 1020),
    },
  );

  const hourlyText = formatHourlyActivity(bucket);
  if (hourlyText) {
    embed.addFields({
      name: "🕒 時間帯別アクティビティ",
      value: hourlyText.slice(0, 1020),
    });
  }

  const healthText = formatHealthSummary(bucket);
  if (healthText) {
    embed.addFields({
      name: "🩺 API 健全性レポート",
      value: healthText.slice(0, 1020),
    });
  }

  const costInsightParts = [
    formatBudgetBar(costUsd, budget),
    formatTokenRatioAndCache(bucket),
    formatHeavyFeaturesTop3(bucket),
    formatModelSavingsSimulation(bucket),
  ].filter((part): part is string => Boolean(part));
  if (costInsightParts.length > 0) {
    embed.addFields({
      name: "💹 コスト最適化 ＆ トークン効率",
      value: costInsightParts.join("\n").slice(0, 1020),
    });
  }

  if (aiComment) {
    embed.addFields({
      name: "🎙️ AI のひとこと総評",
      value: aiComment.slice(0, 1020),
    });
  }

  if (footer) {
    embed.setFooter({ text: footer });
  }
  embed.setTimestamp();
  return embed;
}

export function buildUsageReportComponents(
  monthKey: string,
  now = new Date(),
): ActionRowBuilder<ButtonBuilder>[] {
  const currentMonthKey = formatMonthKey(now);
  const prevMonthKey = getPreviousMonthKeyFromStr(monthKey);
  const nextMonthKey = getNextMonthKeyFromStr(monthKey);
  const isAtOrAfterCurrentMonth = monthKey >= currentMonthKey;

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`usage_nav_${prevMonthKey}`)
      .setLabel(`先月 (${prevMonthKey})`)
      .setEmoji("◀️")
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`usage_nav_${nextMonthKey}`)
      .setLabel(`翌月 (${nextMonthKey})`)
      .setEmoji("▶️")
      .setStyle(ButtonStyle.Secondary)
      .setDisabled(isAtOrAfterCurrentMonth),
    new ButtonBuilder()
      .setCustomId(`usage_csv_${monthKey}`)
      .setLabel("CSV出力")
      .setEmoji("📁")
      .setStyle(ButtonStyle.Primary),
  );

  return [row];
}

export function buildMonthUsageCsvAttachments(
  monthKey: string,
  options?: {
    daily?: Array<[string, UsageBucket]>;
    monthBucket?: UsageBucket;
  },
): { files: AttachmentBuilder[]; summaryParts: string[] } {
  const dailyCsv = buildUsageCsv("daily", {
    daily: options?.daily ?? getAllDailyUsage(),
    monthKey,
  });
  const featureCsv = buildUsageCsv("feature", {
    monthKey,
    monthBucket: options?.monthBucket ?? getMonthlyUsage(monthKey),
  });

  const files: AttachmentBuilder[] = [];
  const summaryParts: string[] = [];
  if (dailyCsv.rowCount > 0) {
    files.push(
      new AttachmentBuilder(Buffer.from(dailyCsv.csv, "utf-8"), {
        name: dailyCsv.filename,
      }),
    );
    summaryParts.push(`日別推移（${dailyCsv.rowCount}行）`);
  }
  if (featureCsv.rowCount > 0) {
    files.push(
      new AttachmentBuilder(Buffer.from(featureCsv.csv, "utf-8"), {
        name: featureCsv.filename,
      }),
    );
    summaryParts.push(`機能別内訳（${featureCsv.rowCount}行）`);
  }

  return { files, summaryParts };
}

export async function handleUsageButton(
  interaction: ButtonInteraction,
): Promise<boolean> {
  if (!interaction.customId.startsWith("usage_")) return false;

  const navMatch = /^usage_nav_(\d{4}-(0[1-9]|1[0-2]))$/.exec(
    interaction.customId,
  );
  if (navMatch) {
    const monthKey = navMatch[1];
    const now = new Date();
    const currentMonth = formatMonthKey(now);
    const isCurrentMonth = monthKey === currentMonth;
    const bucket = getMonthlyUsage(monthKey);
    const prevMonthKey = getPreviousMonthKeyFromStr(monthKey);
    const forecastText = formatForecastAndComparison({
      bucket,
      previousMonthBucket: getMonthlyUsage(prevMonthKey),
      previousMonthKey: prevMonthKey,
      isCurrentMonth,
      now,
    });
    const todayKey = formatLocalDateKey(now);
    const todayBucket = isCurrentMonth ? getDailyUsage(todayKey) : undefined;
    const recentDailyChart = isCurrentMonth
      ? formatLast7DaysChart(now)
      : undefined;
    const periodLabel = isCurrentMonth ? `${monthKey}（今月累計）` : monthKey;
    const components = buildUsageReportComponents(monthKey, now);

    if (bucket.requests > 0) {
      await interaction.deferUpdate();
      const aiComment = await generateUsageAiComment(periodLabel, bucket);
      const embed = buildUsageReportEmbed({
        title: `📊 Gemini API 使用量レポート（${monthKey}）`,
        periodLabel,
        bucket,
        todayBucket,
        todayLabel: todayKey,
        forecastText,
        recentDailyChart,
        aiComment,
        footer: "定期通知の設定は /usage notify set で行えます",
      });
      await interaction.editReply({ embeds: [embed], components });
    } else {
      const embed = buildUsageReportEmbed({
        title: `📊 Gemini API 使用量レポート（${monthKey}）`,
        periodLabel,
        bucket,
        todayBucket,
        todayLabel: todayKey,
        forecastText,
        recentDailyChart,
        footer: "定期通知の設定は /usage notify set で行えます",
      });
      await interaction.update({ embeds: [embed], components });
    }
    return true;
  }

  const csvMatch = /^usage_csv_(\d{4}-(0[1-9]|1[0-2]))$/.exec(
    interaction.customId,
  );
  if (csvMatch) {
    const monthKey = csvMatch[1];
    const { files, summaryParts } = buildMonthUsageCsvAttachments(monthKey);

    if (files.length === 0) {
      await interaction.reply({
        content: `**${monthKey}** の出力対象データはまだありません。`,
        flags: MessageFlags.Ephemeral,
      });
      return true;
    }

    await interaction.reply({
      content: `📁 **${monthKey}** の使用量 CSV（${summaryParts.join("・")}）を出力しました（Excel でそのまま開けます）。`,
      files,
      flags: MessageFlags.Ephemeral,
    });
    return true;
  }

  return false;
}

export function isUsageNotifyDue(
  cfg: UsageNotifyConfig,
  now: Date,
): boolean {
  const todayKey = formatLocalDateKey(now);
  if (cfg.lastSentDate === todayKey) return false;
  if (cfg.time !== formatLocalTimeHHMM(now)) return false;

  if (cfg.frequency === "daily") return true;
  if (cfg.frequency === "weekly") return now.getDay() === 1; // 月曜日
  if (cfg.frequency === "monthly") return now.getDate() === 1; // 毎月1日
  return false;
}

export function shouldSkipEmptyUsageNotify(
  cfg: UsageNotifyConfig,
  options: {
    monthBucket: UsageBucket;
    todayBucket?: UsageBucket;
  },
): boolean {
  if (!cfg.skipIfEmpty) return false;
  if (cfg.frequency === "daily") {
    return (options.todayBucket?.requests ?? 0) <= 0;
  }
  return options.monthBucket.requests <= 0;
}

export async function sendUsageNotifyReport(
  client: Client,
  cfg: UsageNotifyConfig,
  options?: { isTest?: boolean; now?: Date },
): Promise<"sent" | "skipped"> {
  const now = options?.now ?? new Date();
  const isTest = options?.isTest ?? false;
  const todayKey = formatLocalDateKey(now);
  const isMonthly = cfg.frequency === "monthly";
  const monthKey = isMonthly
    ? getPreviousMonthKey(now)
    : formatMonthKey(now);
  const bucket = getMonthlyUsage(monthKey);
  const todayBucket = isMonthly ? undefined : getDailyUsage(todayKey);

  if (
    !isTest &&
    shouldSkipEmptyUsageNotify(cfg, { monthBucket: bucket, todayBucket })
  ) {
    return "skipped";
  }

  const periodLabel = isMonthly
    ? `${monthKey}（先月確定分）`
    : `${monthKey}（今月累計）`;
  const prevMonthKey = getPreviousMonthKeyFromStr(monthKey);
  const forecastText = formatForecastAndComparison({
    bucket,
    previousMonthBucket: getMonthlyUsage(prevMonthKey),
    previousMonthKey: prevMonthKey,
    isCurrentMonth: !isMonthly,
    now,
  });
  const aiComment = await generateUsageAiComment(periodLabel, bucket);

  const baseTitle = isMonthly
    ? `📊 Gemini API 月間使用量レポート（${monthKey}）`
    : `📊 Gemini API 定期使用量レポート（${monthKey}）`;
  const title = isTest ? `🧪 [テスト] ${baseTitle}` : baseTitle;

  const embed = buildUsageReportEmbed({
    title,
    periodLabel,
    bucket,
    todayBucket,
    todayLabel: todayKey,
    forecastText,
    recentDailyChart: isMonthly ? undefined : formatLast7DaysChart(now),
    aiComment,
    footer: `定期通知: ${USAGE_FREQUENCY_LABELS[cfg.frequency]}（${cfg.time}）｜停止は /usage notify off`,
  });

  const components = buildUsageReportComponents(monthKey, now);
  const csvAttachment = isMonthly
    ? buildMonthUsageCsvAttachments(monthKey, { monthBucket: bucket })
    : undefined;
  const sendPayload = {
    content:
      csvAttachment && csvAttachment.files.length > 0
        ? `📎 **${monthKey}** の月次バックアップ CSV（${csvAttachment.summaryParts.join("・")}）を自動添付しました。`
        : undefined,
    embeds: [embed],
    components,
    files:
      csvAttachment && csvAttachment.files.length > 0
        ? csvAttachment.files
        : undefined,
  };

  if (cfg.targetType === "dm") {
    const user = await client.users.fetch(cfg.targetId);
    await user.send(sendPayload);
  } else {
    const channel = await client.channels.fetch(cfg.targetId);
    if (!channel || !channel.isTextBased() || !("send" in channel)) {
      throw new Error("通知先チャンネルにメッセージを送信できません。");
    }
    await channel.send(sendPayload);
  }

  return "sent";
}

export function evaluateAndApplyBudgetAutoStop(
  now = new Date(),
): {
  triggered: boolean;
  monthKey: string;
  currentJpy: number;
  budgetJpy: number;
} | null {
  const budget = getUsageBudgetConfig();
  if (!budget || budget.monthlyBudgetJpy <= 0) return null;
  const billing = getGeminiBillingConfig();
  if (!billing.autoStopOnBudget100 || !billing.enabled) return null;

  const monthKey = formatMonthKey(now);
  const bucket = getMonthlyUsage(monthKey);
  const currentJpy = Math.round(estimateUsageCostUsd(bucket) * USD_TO_JPY);
  if (currentJpy < budget.monthlyBudgetJpy) return null;

  setGeminiBillingConfig({
    enabled: false,
    autoStopOnBudget100: true,
    reason: `月間予算100%到達により自動停止（${monthKey}: ¥${currentJpy.toLocaleString("ja-JP")} / ¥${budget.monthlyBudgetJpy.toLocaleString("ja-JP")}）`,
    updatedAt: now.getTime(),
    updatedBy: "AutoStop (Budget 100%)",
  });
  return {
    triggered: true,
    monthKey,
    currentJpy,
    budgetJpy: budget.monthlyBudgetJpy,
  };
}

async function checkAndSendUsageBudgetAlert(
  client: Client,
  now = new Date(),
): Promise<void> {
  const budget = getUsageBudgetConfig();
  if (!budget) return;
  const autoStopped = evaluateAndApplyBudgetAutoStop(now);
  const monthKey = formatMonthKey(now);
  const bucket = getMonthlyUsage(monthKey);
  const hit = evaluateUsageBudgetAlert(monthKey, bucket, budget);
  if (!hit && !autoStopped) return;

  if (hit) {
    markUsageBudgetAlerted(monthKey, hit.level);
  }

  const ownerId = resolveBotOwnerIdSync(client);
  if (!ownerId) return;

  try {
    const owner = await client.users.fetch(ownerId);
    const bar = formatBudgetBar(estimateUsageCostUsd(bucket), budget) ?? "";
    const level = hit?.level ?? 100;
    const title =
      level >= 100
        ? `🚨 Gemini API 月間予算 100% 到達アラート（${monthKey}）`
        : `⚠️ Gemini API 月間予算 80% 到達アラート（${monthKey}）`;
    const autoStopLine = autoStopped
      ? "🛑 **予算オートストップ発動**: 月間予算 100% 到達のため Gemini API 課金機能を自動停止しました（再開は `/gemini on` またはダッシュボードから）。"
      : "";
    const embed = new EmbedBuilder()
      .setColor(level >= 100 ? 0xe74c3c : 0xf39c12)
      .setTitle(title)
      .setDescription(
        [
          bar,
          autoStopLine,
          `• **今月累計**: **${bucket.requests.toLocaleString("ja-JP")}回** / **${bucket.totalTokens.toLocaleString("ja-JP")} tokens**`,
          formatModelSavingsSimulation(bucket) ?? "",
          "",
          "詳細は `/usage now` で確認、予算変更は `/usage budget` で調整できます。",
        ]
          .filter(Boolean)
          .join("\n"),
      )
      .setTimestamp();
    await owner.send({ embeds: [embed] });
  } catch (error) {
    console.error("[UsageBudget] オーナーへの予算アラート送信失敗:", error);
  }
}

async function processDueUsageNotifies(client: Client): Promise<void> {
  const now = new Date();
  const todayKey = formatLocalDateKey(now);

  await checkAndSendUsageBudgetAlert(client, now);

  for (const cfg of getAllUsageNotifies()) {
    if (!isUsageNotifyDue(cfg, now)) continue;

    // 二重送信防止のため先に記録
    markUsageNotifySent(cfg.id, todayKey);

    try {
      const outcome = await sendUsageNotifyReport(client, cfg, { now });
      console.log(
        outcome === "skipped"
          ? `[UsageNotify] 利用0件のためスキップ: id=${cfg.id} freq=${cfg.frequency}`
          : `[UsageNotify] 定期通知完了: id=${cfg.id} freq=${cfg.frequency}`,
      );
    } catch (error) {
      console.error(`[UsageNotify] 定期通知エラー (id=${cfg.id}):`, error);
    }
  }
}

export function startUsageNotifyScheduler(client: Client): void {
  void processDueUsageNotifies(client);
  registerInterval("usage-notify", CHECK_INTERVAL_MS, () => {
    void processDueUsageNotifies(client);
  });
}
