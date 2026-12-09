import {
  buildUsageCsv,
  estimateCounterCostUsd,
  estimateUsageCostUsd,
  formatMonthKey,
  getPreviousMonthKeyFromStr,
  type UsageExportType,
} from "../../discord/usage.js";
import type {
  UsageBucket,
  UsageNotifyConfig,
  UsageNotifyFrequency,
  UsageNotifyTargetType,
  UsageTokenAlertPeriod,
  UsageTokenAlertRule,
  UsageTokenAlertScope,
} from "../../state/types.js";
import {
  clearUsageBudgetConfig,
  getAllDailyUsage,
  getAllMonthlyUsage,
  getAllUsageNotifies,
  getAllUsageTokenAlerts,
  getDailyUsage,
  getGeminiBillingConfig,
  getMonthlyUsage,
  getUsageBudgetConfig,
  getUsageNotify,
  removeUsageNotify,
  removeUsageTokenAlert,
  setGeminiBillingConfig,
  setGuildGeminiBillingDisabled,
  setUsageBudgetConfig,
  setUsageNotify,
  setUsageTokenAlert,
} from "../../state.js";
import {
  calcP95,
  formatLocalDateKey,
  readJsonBody,
  sendJson,
  USD_TO_JPY,
} from "./http.js";
import type { DashboardRouteContext } from "./types.js";

export interface EvaluatedUsageTokenAlert extends UsageTokenAlertRule {
  targetName: string;
  currentTokens: number;
  currentRequests: number;
  usagePercent: number;
  status: "ok" | "warning" | "exceeded";
}

export function evaluateUsageTokenAlerts(
  rules: UsageTokenAlertRule[],
  dailyBucket: UsageBucket,
  monthlyBucket: UsageBucket,
  guildNames: Record<string, string> = {},
): {
  rules: EvaluatedUsageTokenAlert[];
  triggered: EvaluatedUsageTokenAlert[];
} {
  const evaluated: EvaluatedUsageTokenAlert[] = rules.map((rule) => {
    const bucket = rule.period === "daily" ? dailyBucket : monthlyBucket;
    const counter =
      rule.scope === "guild"
        ? bucket.byGuild?.[rule.targetId]
        : bucket.byUser?.[rule.targetId];
    const currentTokens = counter?.totalTokens ?? 0;
    const currentRequests = counter?.requests ?? 0;
    const usagePercent =
      rule.maxTokens > 0
        ? Math.round((currentTokens / rule.maxTokens) * 1000) / 10
        : 0;
    const status: EvaluatedUsageTokenAlert["status"] =
      usagePercent >= 100 ? "exceeded" : usagePercent >= 80 ? "warning" : "ok";
    const targetName =
      rule.targetLabel ||
      counter?.name ||
      (rule.scope === "guild" ? guildNames[rule.targetId] : undefined) ||
      rule.targetId;
    return {
      ...rule,
      targetName,
      currentTokens,
      currentRequests,
      usagePercent,
      status,
    };
  });

  const triggered = evaluated
    .filter((r) => r.status !== "ok")
    .sort((a, b) => b.usagePercent - a.usagePercent);

  return { rules: evaluated, triggered };
}

function buildUsageResponse(
  monthParam?: string | null,
  guildNames: Record<string, string> = {},
) {
  const now = new Date();
  const currentMonth = formatMonthKey(now);
  const monthKey =
    monthParam && /^\d{4}-\d{2}$/.test(monthParam) ? monthParam : currentMonth;
  const bucket = getMonthlyUsage(monthKey);
  const costUsd = estimateUsageCostUsd(bucket);
  const costJpy = Math.round(costUsd * USD_TO_JPY);
  const budget = getUsageBudgetConfig();

  const recentMonths: string[] = [];
  let cursor = monthKey;
  for (let i = 0; i < 6; i++) {
    recentMonths.unshift(cursor);
    cursor = getPreviousMonthKeyFromStr(cursor);
  }
  const trend = recentMonths.map((mk) => {
    const b = getMonthlyUsage(mk);
    const usd = estimateUsageCostUsd(b);
    return {
      month: mk,
      requests: b.requests,
      totalTokens: b.totalTokens,
      costUsd: Number(usd.toFixed(4)),
      costJpy: Math.round(usd * USD_TO_JPY),
    };
  });

  const availableMonths = [
    ...new Set([currentMonth, ...getAllMonthlyUsage().map(([m]) => m)]),
  ].sort((a, b) => b.localeCompare(a));

  const models = Object.entries(bucket.byModel)
    .map(([model, c]) => {
      const usd = estimateCounterCostUsd(model, c);
      return {
        model,
        requests: c.requests,
        totalTokens: c.totalTokens,
        costUsd: Number(usd.toFixed(4)),
        costJpy: Math.round(usd * USD_TO_JPY),
      };
    })
    .sort((a, b) => b.costUsd - a.costUsd);

  const heavyFeatures = Object.entries(bucket.byFeature ?? {})
    .filter(([, c]) => c.requests > 0)
    .map(([feature, c]) => ({
      feature,
      requests: c.requests,
      totalTokens: c.totalTokens,
      avgTokens: Math.round(c.totalTokens / c.requests),
    }))
    .sort((a, b) => b.avgTokens - a.avgTokens)
    .slice(0, 5);

  const ioTotal = bucket.promptTokens + bucket.candidatesTokens;
  const inputPercent =
    ioTotal > 0 ? Math.round((bucket.promptTokens / ioTotal) * 100) : 0;
  const outputPercent = ioTotal > 0 ? 100 - inputPercent : 0;

  // 3時間ごとの時間帯別アクティビティ
  const hourBuckets = [
    "00-03",
    "03-06",
    "06-09",
    "09-12",
    "12-15",
    "15-18",
    "18-21",
    "21-24",
  ].map((label, idx) => {
    let count = 0;
    for (let h = idx * 3; h < idx * 3 + 3; h++) {
      count += bucket.byHour?.[String(h).padStart(2, "0")] ?? 0;
    }
    return { label, count };
  });

  // ヘビーユーザー Top 10
  const topUsers = Object.entries(bucket.byUser ?? {})
    .map(([userId, u]) => ({
      userId,
      name: u.name || userId,
      requests: u.requests,
      totalTokens: u.totalTokens,
    }))
    .sort((a, b) => b.totalTokens - a.totalTokens)
    .slice(0, 10);

  // サーバー別内訳
  const byGuild = Object.entries(bucket.byGuild ?? {})
    .map(([guildId, g]) => ({
      guildId,
      name: g.name || guildId,
      requests: g.requests,
      totalTokens: g.totalTokens,
    }))
    .sort((a, b) => b.totalTokens - a.totalTokens)
    .slice(0, 10);

  // Flash 系（gemini-2.5-flash 単価）へ寄せた場合の節約試算
  const flashEstUsd = estimateCounterCostUsd("gemini-2.5-flash", {
    requests: bucket.requests,
    promptTokens: bucket.promptTokens,
    candidatesTokens: bucket.candidatesTokens,
    thoughtsTokens: bucket.thoughtsTokens,
    totalTokens: bucket.totalTokens,
  });
  const savedUsd = Math.max(0, costUsd - flashEstUsd);
  const flashSavings = {
    savedUsd: Number(savedUsd.toFixed(4)),
    savedJpy: Math.round(savedUsd * USD_TO_JPY),
    flashEstJpy: Math.round(flashEstUsd * USD_TO_JPY),
  };

  const h = bucket.health;
  const healthSummary = h
    ? (() => {
        const attempts = h.successCount + h.errorCount;
        const successRate =
          attempts > 0 ? Math.round((h.successCount / attempts) * 100) : 100;
        const avgLatencyMs =
          h.successCount > 0
            ? Math.round(h.totalLatencyMs / h.successCount)
            : 0;
        const topFb = Object.entries(h.fallbackTransitions ?? {}).sort(
          (a, b) => b[1] - a[1],
        )[0];
        return {
          successCount: h.successCount,
          errorCount: h.errorCount,
          successRate,
          avgLatencyMs,
          p95LatencyMs: calcP95(h.latencySamples),
          maxLatencyMs: Math.round(h.maxLatencyMs ?? 0),
          maxLatencyFeature: h.maxLatencyFeature ?? null,
          fallbackCount: h.fallbackCount,
          topFallbackRoute: topFb ? `${topFb[0]} (${topFb[1]}回)` : null,
          errorsByType: {
            rate_limit: h.errorsByType?.rate_limit ?? 0,
            overloaded: h.errorsByType?.overloaded ?? 0,
            timeout: h.errorsByType?.timeout ?? 0,
            other: h.errorsByType?.other ?? 0,
          },
        };
      })()
    : null;

  // 選択月の日別コストカレンダー（1日〜末日のヒートマップ）
  const [hmYearStr, hmMonthStr] = monthKey.split("-");
  const hmYear = Number(hmYearStr);
  const hmMonth = Number(hmMonthStr);
  const daysInMonth =
    Number.isFinite(hmYear) && Number.isFinite(hmMonth)
      ? new Date(hmYear, hmMonth, 0).getDate()
      : 31;
  const dailyMap = new Map(getAllDailyUsage());
  const rawHeatmapDays = Array.from({ length: daysInMonth }, (_, idx) => {
    const day = idx + 1;
    const date = `${monthKey}-${String(day).padStart(2, "0")}`;
    const weekday = new Date(hmYear, hmMonth - 1, day).getDay();
    const d = dailyMap.get(date);
    const dCostUsd = d ? estimateUsageCostUsd(d) : 0;
    return {
      date,
      day,
      weekday,
      requests: d?.requests ?? 0,
      totalTokens: d?.totalTokens ?? 0,
      costUsd: Number(dCostUsd.toFixed(4)),
      costJpy: Math.round(dCostUsd * USD_TO_JPY),
    };
  });
  const maxHeatmapTokens = rawHeatmapDays.reduce(
    (max, item) => Math.max(max, item.totalTokens),
    0,
  );
  const dailyHeatmap = rawHeatmapDays.map((item) => {
    let intensity = 0;
    if (item.totalTokens > 0 && maxHeatmapTokens > 0) {
      const ratio = item.totalTokens / maxHeatmapTokens;
      intensity = ratio >= 0.75 ? 4 : ratio >= 0.5 ? 3 : ratio >= 0.25 ? 2 : 1;
    }
    return { ...item, intensity };
  });

  return {
    monthKey,
    availableMonths,
    total: {
      requests: bucket.requests,
      promptTokens: bucket.promptTokens,
      candidatesTokens: bucket.candidatesTokens,
      totalTokens: bucket.totalTokens,
    },
    ioRatio: { inputPercent, outputPercent },
    costUsd: Number(costUsd.toFixed(4)),
    costJpy,
    budgetJpy: budget?.monthlyBudgetJpy ?? null,
    budgetPercent:
      budget && budget.monthlyBudgetJpy > 0
        ? Math.round((costJpy / budget.monthlyBudgetJpy) * 100)
        : null,
    geminiBilling: getGeminiBillingConfig(),
    models,
    heavyFeatures,
    hourBuckets,
    topUsers,
    byGuild,
    flashSavings,
    healthSummary,
    trend,
    dailyHeatmap,
    usageNotifies: getAllUsageNotifies().map((n) => ({
      id: n.id,
      targetType: n.targetType,
      targetId: n.targetId,
      frequency: n.frequency,
      time: n.time,
      skipIfEmpty: Boolean(n.skipIfEmpty),
      lastSentDate: n.lastSentDate ?? null,
    })),
    tokenAlerts: evaluateUsageTokenAlerts(
      getAllUsageTokenAlerts(),
      getDailyUsage(formatLocalDateKey(now)),
      getMonthlyUsage(formatMonthKey(now)),
      guildNames,
    ),
  };
}

export async function handleUsageRoutes(
  ctx: DashboardRouteContext,
): Promise<boolean> {
  const { req, res, method, url, options, guildNames } = ctx;

  if (method === "GET" && url.pathname === "/api/usage") {
    sendJson(
      res,
      200,
      buildUsageResponse(url.searchParams.get("month"), guildNames),
    );
    return true;
  }

  if (method === "POST" && url.pathname === "/api/usage/token-alerts") {
    const body = (await readJsonBody(req)) as {
      scope?: UsageTokenAlertScope;
      targetId?: string;
      targetLabel?: string;
      period?: UsageTokenAlertPeriod;
      maxTokens?: number;
    };
    const scope: UsageTokenAlertScope =
      body.scope === "user" ? "user" : "guild";
    const period: UsageTokenAlertPeriod =
      body.period === "daily" ? "daily" : "monthly";
    const targetId = body.targetId?.trim() ?? "";
    const maxTokens = Number(body.maxTokens);
    if (!targetId) {
      sendJson(res, 400, { error: "targetId is required" });
      return true;
    }
    if (!Number.isFinite(maxTokens) || maxTokens < 1000) {
      sendJson(res, 400, {
        error: "maxTokens must be at least 1000",
      });
      return true;
    }
    const id = `${scope}:${period}:${targetId}`;
    const rule = setUsageTokenAlert({
      id,
      scope,
      targetId,
      ...(body.targetLabel?.trim()
        ? { targetLabel: body.targetLabel.trim().slice(0, 60) }
        : {}),
      period,
      maxTokens: Math.round(maxTokens),
      createdAt: Date.now(),
    });
    sendJson(res, 200, { ok: true, rule });
    return true;
  }

  if (
    method === "DELETE" &&
    url.pathname.startsWith("/api/usage/token-alerts/")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/usage/token-alerts/".length),
    );
    const removed = removeUsageTokenAlert(id);
    sendJson(res, removed ? 200 : 404, { ok: removed });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/usage/budget") {
    const body = (await readJsonBody(req)) as {
      monthlyBudgetJpy?: number | null;
    };
    if (
      body.monthlyBudgetJpy === null ||
      body.monthlyBudgetJpy === undefined ||
      body.monthlyBudgetJpy <= 0
    ) {
      clearUsageBudgetConfig();
      sendJson(res, 200, { ok: true, budgetJpy: null });
      return true;
    }
    const saved = setUsageBudgetConfig(Math.round(body.monthlyBudgetJpy));
    sendJson(res, 200, { ok: true, budgetJpy: saved.monthlyBudgetJpy });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/usage/notifies") {
    const body = (await readJsonBody(req)) as {
      id?: string;
      targetType?: UsageNotifyTargetType;
      targetId?: string;
      frequency?: UsageNotifyFrequency;
      time?: string;
      skipIfEmpty?: boolean;
    };
    const targetType: UsageNotifyTargetType =
      body.targetType === "dm" ? "dm" : "channel";
    const targetId = body.targetId?.trim() ?? "";
    if (!targetId) {
      sendJson(res, 400, { error: "targetId is required" });
      return true;
    }
    const validFreqs: UsageNotifyFrequency[] = ["daily", "weekly", "monthly"];
    const frequency: UsageNotifyFrequency =
      body.frequency && validFreqs.includes(body.frequency)
        ? body.frequency
        : "monthly";
    const time = body.time?.trim() || "09:00";
    if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
      sendJson(res, 400, { error: "time must be HH:MM (00:00 - 23:59)" });
      return true;
    }
    const id = body.id?.trim() || `${targetType}:${targetId}`;
    const existing = getUsageNotify(id);
    const entry: UsageNotifyConfig = {
      id,
      targetType,
      targetId,
      frequency,
      time,
      skipIfEmpty: Boolean(body.skipIfEmpty),
      lastSentDate: existing?.lastSentDate,
    };
    setUsageNotify(entry);
    sendJson(res, 200, { ok: true, entry });
    return true;
  }

  if (
    method === "POST" &&
    url.pathname.startsWith("/api/usage/notifies/") &&
    url.pathname.endsWith("/test")
  ) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/usage/notifies/".length, -"/test".length),
    );
    const cfg = getUsageNotify(id);
    if (!cfg) {
      sendJson(res, 404, { error: "Usage notify config not found" });
      return true;
    }
    if (!options.onTestUsageNotify) {
      sendJson(res, 501, {
        error: "Test usage notify is unavailable in this environment",
      });
      return true;
    }
    const outcome = await options.onTestUsageNotify(cfg);
    sendJson(res, 200, { ok: true, outcome });
    return true;
  }

  if (method === "DELETE" && url.pathname.startsWith("/api/usage/notifies/")) {
    const id = decodeURIComponent(
      url.pathname.slice("/api/usage/notifies/".length),
    );
    const removed = removeUsageNotify(id);
    sendJson(res, removed ? 200 : 404, { ok: removed });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/gemini/billing") {
    const body = (await readJsonBody(req)) as {
      enabled?: boolean;
      reason?: string | null;
      autoStopOnBudget100?: boolean;
    };
    const current = getGeminiBillingConfig();
    const nextEnabled =
      typeof body.enabled === "boolean" ? body.enabled : current.enabled;
    const nextReason =
      body.reason !== undefined
        ? body.reason?.trim().slice(0, 120) || undefined
        : nextEnabled
          ? undefined
          : current.reason;
    const nextAutoStop =
      typeof body.autoStopOnBudget100 === "boolean"
        ? body.autoStopOnBudget100
        : current.autoStopOnBudget100;
    const saved = setGeminiBillingConfig({
      enabled: nextEnabled,
      reason: nextEnabled ? undefined : nextReason,
      autoStopOnBudget100: nextAutoStop,
      updatedAt: Date.now(),
      updatedBy: "Dashboard",
    });
    let commandSync: { guildCount: number; commandCount: number } | undefined;
    let syncError: string | undefined;
    if (current.enabled !== nextEnabled && options.onResyncCommands) {
      try {
        commandSync = await options.onResyncCommands();
      } catch (err) {
        syncError = err instanceof Error ? err.message : String(err);
      }
    }
    sendJson(res, 200, {
      ok: true,
      geminiBilling: saved,
      commandSync,
      syncError,
    });
    return true;
  }

  if (method === "POST" && url.pathname === "/api/gemini/billing/guild") {
    const body = (await readJsonBody(req)) as {
      guildId?: string;
      enabled?: boolean;
      reason?: string | null;
    };
    const guildId = body.guildId?.trim() ?? "";
    if (!guildId) {
      sendJson(res, 400, { error: "guildId is required" });
      return true;
    }
    const enabled = body.enabled !== false;
    const reason = body.reason?.trim().slice(0, 120) || undefined;
    const saved = setGuildGeminiBillingDisabled(guildId, !enabled, {
      reason,
      updatedAt: Date.now(),
      updatedBy: "Dashboard",
    });
    let commandSync: { commandCount: number; aiHidden: boolean } | undefined;
    let syncError: string | undefined;
    if (options.onSyncGuildCommands) {
      try {
        commandSync = await options.onSyncGuildCommands(guildId);
      } catch (err) {
        syncError = err instanceof Error ? err.message : String(err);
      }
    }
    sendJson(res, 200, {
      ok: true,
      guildId,
      enabled,
      geminiBilling: saved,
      commandSync,
      syncError,
    });
    return true;
  }

  if (method === "GET" && url.pathname === "/api/usage/csv") {
    const rawType = url.searchParams.get("type") ?? "daily";
    const exportType: UsageExportType =
      rawType === "monthly" || rawType === "feature" ? rawType : "daily";
    const rawMonth = url.searchParams.get("month");
    const monthKey =
      rawMonth && /^\d{4}-\d{2}$/.test(rawMonth)
        ? rawMonth
        : formatMonthKey(new Date());
    const { filename, csv } = buildUsageCsv(exportType, {
      daily: getAllDailyUsage(),
      monthly: getAllMonthlyUsage(),
      monthKey,
      monthBucket: getMonthlyUsage(monthKey),
    });
    res.writeHead(200, {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="${filename}"`,
      "Cache-Control": "no-store",
    });
    res.end(`\uFEFF${csv}`);
    return true;
  }

  return false;
}
