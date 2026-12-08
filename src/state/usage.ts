import { getCurrentUsageUser } from "../usageContext.js";
import { persistState, registerStateSlice } from "./persistence.js";
import type {
  GeminiBillingConfig,
  GeminiBillingGuildOverride,
  UsageBucket,
  UsageBudgetConfig,
  UsageCounter,
  UsageErrorKind,
  UsageHealthStats,
  UsageNotifyConfig,
  UsageTokenAlertRule,
  UsageUserCounter,
} from "./types.js";

// --- Gemini API 使用量・定期通知 ---
const usageDailyStore = new Map<string, UsageBucket>();
const usageMonthlyStore = new Map<string, UsageBucket>();
const usageNotifyStore = new Map<string, UsageNotifyConfig>();
const usageTokenAlertStore = new Map<string, UsageTokenAlertRule>();
let usageBudgetConfig: UsageBudgetConfig | undefined;
let geminiBillingConfig: GeminiBillingConfig = { enabled: true };
const MAX_DAILY_USAGE_DAYS = 90;
const MAX_LATENCY_SAMPLES = 200;

function createEmptyCounter(): UsageCounter {
  return {
    requests: 0,
    promptTokens: 0,
    candidatesTokens: 0,
    thoughtsTokens: 0,
    totalTokens: 0,
  };
}

function createEmptyHealthStats(): UsageHealthStats {
  return {
    successCount: 0,
    errorCount: 0,
    fallbackCount: 0,
    totalLatencyMs: 0,
  };
}

function createEmptyUsageBucket(): UsageBucket {
  return {
    ...createEmptyCounter(),
    byModel: {},
    byUser: {},
    byFeature: {},
    byGuild: {},
    byHour: {},
    health: createEmptyHealthStats(),
  };
}

function addToCounter(target: UsageCounter, delta: UsageCounter): void {
  target.requests += delta.requests;
  target.promptTokens += delta.promptTokens;
  target.candidatesTokens += delta.candidatesTokens;
  target.thoughtsTokens += delta.thoughtsTokens;
  target.totalTokens += delta.totalTokens;
  if (delta.cachedTokens && delta.cachedTokens > 0) {
    target.cachedTokens = (target.cachedTokens ?? 0) + delta.cachedTokens;
  }
}

function addToUsageBucket(
  store: Map<string, UsageBucket>,
  key: string,
  model: string,
  delta: UsageCounter,
  user?: { userId: string; userName: string; guildId?: string; guildName?: string },
  feature?: string,
  meta?: {
    latencyMs?: number;
    didFallback?: boolean;
    fallbackFromModel?: string;
    hourKey?: string;
  },
): void {
  const bucket = store.get(key) ?? createEmptyUsageBucket();
  addToCounter(bucket, delta);
  const modelCounter = bucket.byModel[model] ?? createEmptyCounter();
  addToCounter(modelCounter, delta);
  bucket.byModel[model] = modelCounter;

  if (user) {
    if (!bucket.byUser) bucket.byUser = {};
    const userCounter = bucket.byUser[user.userId] ?? {
      name: user.userName,
      ...createEmptyCounter(),
    };
    userCounter.name = user.userName;
    addToCounter(userCounter, delta);
    bucket.byUser[user.userId] = userCounter;

    if (user.guildId) {
      if (!bucket.byGuild) bucket.byGuild = {};
      const guildName = user.guildName || (user.guildId === "dm" ? "DM" : user.guildId);
      const guildCounter = bucket.byGuild[user.guildId] ?? {
        name: guildName,
        ...createEmptyCounter(),
      };
      guildCounter.name = guildName;
      addToCounter(guildCounter, delta);
      bucket.byGuild[user.guildId] = guildCounter;
    }
  }

  if (feature) {
    if (!bucket.byFeature) bucket.byFeature = {};
    const featureCounter = bucket.byFeature[feature] ?? createEmptyCounter();
    addToCounter(featureCounter, delta);
    bucket.byFeature[feature] = featureCounter;
  }

  if (meta?.hourKey) {
    if (!bucket.byHour) bucket.byHour = {};
    bucket.byHour[meta.hourKey] =
      (bucket.byHour[meta.hourKey] ?? 0) + delta.requests;
  }

  if (!bucket.health) bucket.health = createEmptyHealthStats();
  bucket.health.successCount += 1;
  if (meta?.didFallback) {
    bucket.health.fallbackCount += 1;
    if (meta.fallbackFromModel) {
      if (!bucket.health.fallbackTransitions) {
        bucket.health.fallbackTransitions = {};
      }
      const routeKey = `${meta.fallbackFromModel} -> ${model}`;
      bucket.health.fallbackTransitions[routeKey] =
        (bucket.health.fallbackTransitions[routeKey] ?? 0) + 1;
    }
  }
  if (
    typeof meta?.latencyMs === "number" &&
    Number.isFinite(meta.latencyMs) &&
    meta.latencyMs >= 0
  ) {
    const roundedMs = Math.round(meta.latencyMs);
    bucket.health.totalLatencyMs += roundedMs;
    if (!bucket.health.latencySamples) {
      bucket.health.latencySamples = [];
    }
    bucket.health.latencySamples.push(roundedMs);
    if (bucket.health.latencySamples.length > MAX_LATENCY_SAMPLES) {
      bucket.health.latencySamples.splice(
        0,
        bucket.health.latencySamples.length - MAX_LATENCY_SAMPLES,
      );
    }
    if (roundedMs >= (bucket.health.maxLatencyMs ?? 0)) {
      bucket.health.maxLatencyMs = roundedMs;
      if (feature) {
        bucket.health.maxLatencyFeature = feature;
      }
    }
  }

  store.set(key, bucket);
}

function formatDateKeyLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatMonthKeyLocal(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  return `${y}-${m}`;
}

function normalizeFeatureFromLabel(label?: string): string {
  if (!label) return "その他";
  const lower = label.toLowerCase();
  if (lower.includes("ogiri")) return "/ogiri";
  if (lower.includes("ranking") || lower.includes("tierlist")) return "/ranking";
  if (lower.includes("synchro")) return "/synchro";
  if (lower.includes("codenames")) return "/codenames";
  if (lower.includes("anison")) return "/anison";
  if (lower.includes("intro")) return "/intro";
  if (lower.includes("profile")) return "/profile";
  if (lower.includes("appraise")) return "/appraise";
  if (lower.includes("lovestory")) return "/lovestory";
  if (lower.includes("search")) return "/search・ダイジェスト";
  if (lower.includes("summarize")) return "/summarize";
  if (lower.includes("url")) return "/url";
  if (lower.includes("translate")) return "翻訳";
  return label;
}

export function recordGeminiUsage(
  model: string,
  usage?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
    totalTokenCount?: number;
    cachedContentTokenCount?: number;
  },
  fallbackLabel?: string,
  meta?: { latencyMs?: number; didFallback?: boolean; fallbackFromModel?: string },
  now = new Date(),
): void {
  const promptTokens =
    typeof usage?.promptTokenCount === "number" && usage.promptTokenCount > 0
      ? usage.promptTokenCount
      : 0;
  const candidatesTokens =
    typeof usage?.candidatesTokenCount === "number" &&
    usage.candidatesTokenCount > 0
      ? usage.candidatesTokenCount
      : 0;
  const thoughtsTokens =
    typeof usage?.thoughtsTokenCount === "number" &&
    usage.thoughtsTokenCount > 0
      ? usage.thoughtsTokenCount
      : 0;
  const cachedTokens =
    typeof usage?.cachedContentTokenCount === "number" &&
    usage.cachedContentTokenCount > 0
      ? usage.cachedContentTokenCount
      : 0;
  const totalTokens =
    typeof usage?.totalTokenCount === "number" && usage.totalTokenCount > 0
      ? usage.totalTokenCount
      : promptTokens + candidatesTokens + thoughtsTokens;

  const delta: UsageCounter = {
    requests: 1,
    promptTokens,
    candidatesTokens,
    thoughtsTokens,
    totalTokens,
    ...(cachedTokens > 0 ? { cachedTokens } : {}),
  };

  const activeUser = getCurrentUsageUser();
  const feature =
    activeUser?.feature || normalizeFeatureFromLabel(fallbackLabel);
  const hourKey = String(now.getHours()).padStart(2, "0");
  const fullMeta = { ...meta, hourKey };
  addToUsageBucket(
    usageDailyStore,
    formatDateKeyLocal(now),
    model,
    delta,
    activeUser,
    feature,
    fullMeta,
  );
  addToUsageBucket(
    usageMonthlyStore,
    formatMonthKeyLocal(now),
    model,
    delta,
    activeUser,
    feature,
    fullMeta,
  );

  // 日別履歴は直近90日分のみ保持
  if (usageDailyStore.size > MAX_DAILY_USAGE_DAYS) {
    const sortedKeys = [...usageDailyStore.keys()].sort();
    const removeCount = sortedKeys.length - MAX_DAILY_USAGE_DAYS;
    for (let i = 0; i < removeCount; i++) {
      usageDailyStore.delete(sortedKeys[i]);
    }
  }

  persistState();
}

export function recordGeminiError(
  kind: UsageErrorKind = "other",
  now = new Date(),
): void {
  const addErr = (store: Map<string, UsageBucket>, key: string) => {
    const bucket = store.get(key) ?? createEmptyUsageBucket();
    if (!bucket.health) bucket.health = createEmptyHealthStats();
    bucket.health.errorCount += 1;
    if (!bucket.health.errorsByType) bucket.health.errorsByType = {};
    bucket.health.errorsByType[kind] =
      (bucket.health.errorsByType[kind] ?? 0) + 1;
    store.set(key, bucket);
  };
  addErr(usageDailyStore, formatDateKeyLocal(now));
  addErr(usageMonthlyStore, formatMonthKeyLocal(now));
  persistState();
}

export function getDailyUsage(dateKey: string): UsageBucket {
  return usageDailyStore.get(dateKey) ?? createEmptyUsageBucket();
}

export function getMonthlyUsage(monthKey: string): UsageBucket {
  return usageMonthlyStore.get(monthKey) ?? createEmptyUsageBucket();
}

export function getAllDailyUsage(): Array<[string, UsageBucket]> {
  return [...usageDailyStore.entries()].sort(([a], [b]) => a.localeCompare(b));
}

export function getAllMonthlyUsage(): Array<[string, UsageBucket]> {
  return [...usageMonthlyStore.entries()].sort(([a], [b]) =>
    a.localeCompare(b),
  );
}

export function setUsageNotify(cfg: UsageNotifyConfig): void {
  usageNotifyStore.set(cfg.id, cfg);
  persistState();
}

export function removeUsageNotify(id: string): boolean {
  const deleted = usageNotifyStore.delete(id);
  if (deleted) persistState();
  return deleted;
}

export function getUsageNotify(id: string): UsageNotifyConfig | undefined {
  return usageNotifyStore.get(id);
}

export function getAllUsageNotifies(): UsageNotifyConfig[] {
  return [...usageNotifyStore.values()];
}

export function markUsageNotifySent(id: string, dateKey: string): void {
  const entry = usageNotifyStore.get(id);
  if (!entry) return;
  entry.lastSentDate = dateKey;
  persistState();
}

export function getUsageBudgetConfig(): UsageBudgetConfig | undefined {
  return usageBudgetConfig ? { ...usageBudgetConfig } : undefined;
}

export function setUsageBudgetConfig(monthlyBudgetJpy: number): UsageBudgetConfig {
  const safeJpy = Math.max(1, Math.round(monthlyBudgetJpy));
  usageBudgetConfig = {
    ...(usageBudgetConfig ?? { monthlyBudgetJpy: safeJpy }),
    monthlyBudgetJpy: safeJpy,
  };
  persistState();
  return { ...usageBudgetConfig };
}

export function clearUsageBudgetConfig(): boolean {
  if (!usageBudgetConfig) return false;
  usageBudgetConfig = undefined;
  persistState();
  return true;
}

export function markUsageBudgetAlerted(monthKey: string, level: 80 | 100): void {
  if (!usageBudgetConfig) return;
  if (level === 100) {
    usageBudgetConfig.alertedMonth100 = monthKey;
    usageBudgetConfig.alertedMonth80 = monthKey;
  } else {
    usageBudgetConfig.alertedMonth80 = monthKey;
  }
  persistState();
}

const MAX_COMMAND_USAGE_DAILY_KEYS = 90;
const commandUsageDailyStore = new Map<string, Record<string, number>>();
const commandUsageTotalStore = new Map<string, number>();

export function recordCommandExecution(
  commandName: string,
  now = new Date(),
): void {
  const raw = commandName.trim();
  if (!raw) return;
  const key = raw.startsWith("/") ? raw : `/${raw}`;
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  const dateKey = `${y}-${m}-${d}`;
  const dayMap = { ...(commandUsageDailyStore.get(dateKey) ?? {}) };
  dayMap[key] = (dayMap[key] ?? 0) + 1;
  commandUsageDailyStore.set(dateKey, dayMap);
  commandUsageTotalStore.set(key, (commandUsageTotalStore.get(key) ?? 0) + 1);
  if (commandUsageDailyStore.size > MAX_COMMAND_USAGE_DAILY_KEYS) {
    const oldest = [...commandUsageDailyStore.keys()].sort()[0];
    if (oldest) commandUsageDailyStore.delete(oldest);
  }
  persistState();
}

export function getAllCommandUsageDaily(): Array<[string, Record<string, number>]> {
  return [...commandUsageDailyStore.entries()]
    .sort((a, b) => a[0].localeCompare(b[0]))
    .map(([dateKey, counts]) => [dateKey, { ...counts }]);
}

export function getAllCommandUsageTotal(): Record<string, number> {
  return Object.fromEntries(commandUsageTotalStore);
}

export function getGeminiBillingConfig(): GeminiBillingConfig {
  return {
    ...geminiBillingConfig,
    ...(geminiBillingConfig.disabledGuilds
      ? {
          disabledGuilds: Object.fromEntries(
            Object.entries(geminiBillingConfig.disabledGuilds).map(([k, v]) => [
              k,
              { ...v },
            ]),
          ),
        }
      : {}),
  };
}

export function isGeminiBillingEnabled(): boolean {
  return geminiBillingConfig.enabled;
}

export function isGeminiBillingEnabledForGuild(guildId?: string): boolean {
  if (!geminiBillingConfig.enabled) return false;
  if (guildId && geminiBillingConfig.disabledGuilds?.[guildId]) return false;
  return true;
}

export function setGeminiBillingConfig(
  next: GeminiBillingConfig,
): GeminiBillingConfig {
  const trimmedReason = next.reason?.trim() || undefined;
  const autoStop =
    typeof next.autoStopOnBudget100 === "boolean"
      ? next.autoStopOnBudget100
      : geminiBillingConfig.autoStopOnBudget100;
  const disabledGuilds =
    next.disabledGuilds !== undefined
      ? next.disabledGuilds
      : geminiBillingConfig.disabledGuilds;
  const hasDisabledGuilds =
    disabledGuilds && Object.keys(disabledGuilds).length > 0;
  geminiBillingConfig = {
    enabled: Boolean(next.enabled),
    ...(trimmedReason ? { reason: trimmedReason } : {}),
    ...(autoStop ? { autoStopOnBudget100: true } : {}),
    ...(typeof next.updatedAt === "number" ? { updatedAt: next.updatedAt } : {}),
    ...(next.updatedBy ? { updatedBy: next.updatedBy } : {}),
    ...(hasDisabledGuilds ? { disabledGuilds: { ...disabledGuilds } } : {}),
  };
  persistState();
  return getGeminiBillingConfig();
}

export function setGuildGeminiBillingDisabled(
  guildId: string,
  disabled: boolean,
  meta?: GeminiBillingGuildOverride,
): GeminiBillingConfig {
  const nextMap: Record<string, GeminiBillingGuildOverride> = {
    ...(geminiBillingConfig.disabledGuilds ?? {}),
  };
  if (disabled) {
    const trimmedReason = meta?.reason?.trim() || undefined;
    nextMap[guildId] = {
      ...(trimmedReason ? { reason: trimmedReason } : {}),
      ...(typeof meta?.updatedAt === "number"
        ? { updatedAt: meta.updatedAt }
        : { updatedAt: Date.now() }),
      ...(meta?.updatedBy ? { updatedBy: meta.updatedBy } : {}),
    };
  } else {
    delete nextMap[guildId];
  }
  return setGeminiBillingConfig({
    ...geminiBillingConfig,
    disabledGuilds: nextMap,
  });
}

export function getAllUsageTokenAlerts(): UsageTokenAlertRule[] {
  return [...usageTokenAlertStore.values()].sort(
    (a, b) => a.createdAt - b.createdAt,
  );
}

export function setUsageTokenAlert(rule: UsageTokenAlertRule): UsageTokenAlertRule {
  usageTokenAlertStore.set(rule.id, rule);
  persistState();
  return rule;
}

export function removeUsageTokenAlert(id: string): boolean {
  const deleted = usageTokenAlertStore.delete(id);
  if (deleted) persistState();
  return deleted;
}

registerStateSlice({
  serialize: () => ({
    usageDaily: Object.fromEntries(usageDailyStore),
    usageMonthly: Object.fromEntries(usageMonthlyStore),
    commandUsageDaily: Object.fromEntries(commandUsageDailyStore),
    commandUsageTotal: Object.fromEntries(commandUsageTotalStore),
    usageNotifies: Object.fromEntries(usageNotifyStore),
    ...(usageTokenAlertStore.size > 0
      ? { usageTokenAlerts: Object.fromEntries(usageTokenAlertStore) }
      : {}),
    ...(usageBudgetConfig ? { usageBudget: usageBudgetConfig } : {}),
    geminiBilling: geminiBillingConfig,
  }),
  hydrate: (parsed) => {
    const parseUsageBucket = (raw: unknown): UsageBucket | null => {
      if (!raw || typeof raw !== "object") return null;
      const b = raw as Partial<UsageBucket>;
      if (typeof b.requests !== "number") return null;
      const byModel: Record<string, UsageCounter> = {};
      if (b.byModel && typeof b.byModel === "object") {
        for (const [mName, mc] of Object.entries(b.byModel)) {
          if (mc && typeof mc.requests === "number") {
            byModel[mName] = {
              requests: mc.requests,
              promptTokens:
                typeof mc.promptTokens === "number" ? mc.promptTokens : 0,
              candidatesTokens:
                typeof mc.candidatesTokens === "number"
                  ? mc.candidatesTokens
                  : 0,
              thoughtsTokens:
                typeof mc.thoughtsTokens === "number" ? mc.thoughtsTokens : 0,
              totalTokens:
                typeof mc.totalTokens === "number" ? mc.totalTokens : 0,
            };
          }
        }
      }
      const byUser: Record<string, UsageUserCounter> = {};
      if (b.byUser && typeof b.byUser === "object") {
        for (const [uid, uc] of Object.entries(b.byUser)) {
          if (uc && typeof uc.name === "string" && typeof uc.requests === "number") {
            byUser[uid] = {
              name: uc.name,
              requests: uc.requests,
              promptTokens:
                typeof uc.promptTokens === "number" ? uc.promptTokens : 0,
              candidatesTokens:
                typeof uc.candidatesTokens === "number"
                  ? uc.candidatesTokens
                  : 0,
              thoughtsTokens:
                typeof uc.thoughtsTokens === "number" ? uc.thoughtsTokens : 0,
              totalTokens:
                typeof uc.totalTokens === "number" ? uc.totalTokens : 0,
            };
          }
        }
      }
      const byFeature: Record<string, UsageCounter> = {};
      if (b.byFeature && typeof b.byFeature === "object") {
        for (const [fName, fc] of Object.entries(b.byFeature)) {
          if (fc && typeof fc.requests === "number") {
            byFeature[fName] = {
              requests: fc.requests,
              promptTokens:
                typeof fc.promptTokens === "number" ? fc.promptTokens : 0,
              candidatesTokens:
                typeof fc.candidatesTokens === "number"
                  ? fc.candidatesTokens
                  : 0,
              thoughtsTokens:
                typeof fc.thoughtsTokens === "number" ? fc.thoughtsTokens : 0,
              totalTokens:
                typeof fc.totalTokens === "number" ? fc.totalTokens : 0,
            };
          }
        }
      }
      const byGuild: Record<string, UsageUserCounter> = {};
      if (b.byGuild && typeof b.byGuild === "object") {
        for (const [gid, gc] of Object.entries(b.byGuild)) {
          if (gc && typeof gc.name === "string" && typeof gc.requests === "number") {
            byGuild[gid] = {
              name: gc.name,
              requests: gc.requests,
              promptTokens:
                typeof gc.promptTokens === "number" ? gc.promptTokens : 0,
              candidatesTokens:
                typeof gc.candidatesTokens === "number"
                  ? gc.candidatesTokens
                  : 0,
              thoughtsTokens:
                typeof gc.thoughtsTokens === "number" ? gc.thoughtsTokens : 0,
              totalTokens:
                typeof gc.totalTokens === "number" ? gc.totalTokens : 0,
            };
          }
        }
      }
      const byHour: Record<string, number> = {};
      if (b.byHour && typeof b.byHour === "object") {
        for (const [hKey, count] of Object.entries(b.byHour)) {
          if (typeof count === "number" && Number.isFinite(count) && count > 0) {
            byHour[hKey] = count;
          }
        }
      }
      const health: UsageHealthStats | undefined =
        b.health && typeof b.health === "object"
          ? {
              successCount:
                typeof b.health.successCount === "number"
                  ? b.health.successCount
                  : 0,
              errorCount:
                typeof b.health.errorCount === "number"
                  ? b.health.errorCount
                  : 0,
              fallbackCount:
                typeof b.health.fallbackCount === "number"
                  ? b.health.fallbackCount
                  : 0,
              totalLatencyMs:
                typeof b.health.totalLatencyMs === "number"
                  ? b.health.totalLatencyMs
                  : 0,
              ...(typeof b.health.maxLatencyMs === "number" &&
              Number.isFinite(b.health.maxLatencyMs)
                ? { maxLatencyMs: b.health.maxLatencyMs }
                : {}),
              ...(typeof b.health.maxLatencyFeature === "string"
                ? { maxLatencyFeature: b.health.maxLatencyFeature }
                : {}),
              ...(Array.isArray(b.health.latencySamples)
                ? {
                    latencySamples: b.health.latencySamples
                      .filter((v): v is number => typeof v === "number" && Number.isFinite(v) && v >= 0)
                      .slice(-MAX_LATENCY_SAMPLES),
                  }
                : {}),
              ...(b.health.errorsByType && typeof b.health.errorsByType === "object"
                ? {
                    errorsByType: Object.fromEntries(
                      Object.entries(b.health.errorsByType).filter(
                        ([, v]) => typeof v === "number" && Number.isFinite(v) && v > 0,
                      ),
                    ) as Partial<Record<UsageErrorKind, number>>,
                  }
                : {}),
              ...(b.health.fallbackTransitions &&
              typeof b.health.fallbackTransitions === "object"
                ? {
                    fallbackTransitions: Object.fromEntries(
                      Object.entries(b.health.fallbackTransitions).filter(
                        ([, v]) => typeof v === "number" && Number.isFinite(v) && v > 0,
                      ),
                    ),
                  }
                : {}),
            }
          : undefined;
      return {
        requests: b.requests,
        promptTokens: typeof b.promptTokens === "number" ? b.promptTokens : 0,
        candidatesTokens:
          typeof b.candidatesTokens === "number" ? b.candidatesTokens : 0,
        thoughtsTokens:
          typeof b.thoughtsTokens === "number" ? b.thoughtsTokens : 0,
        totalTokens: typeof b.totalTokens === "number" ? b.totalTokens : 0,
        ...(typeof b.cachedTokens === "number" && b.cachedTokens > 0
          ? { cachedTokens: b.cachedTokens }
          : {}),
        byModel,
        byUser,
        byFeature,
        byGuild,
        byHour,
        health,
      };
    };

    if (parsed.usageDaily && typeof parsed.usageDaily === "object") {
      for (const [dateKey, raw] of Object.entries(parsed.usageDaily)) {
        const bucket = parseUsageBucket(raw);
        if (bucket) usageDailyStore.set(dateKey, bucket);
      }
    }

    if (parsed.usageMonthly && typeof parsed.usageMonthly === "object") {
      for (const [monthKey, raw] of Object.entries(parsed.usageMonthly)) {
        const bucket = parseUsageBucket(raw);
        if (bucket) usageMonthlyStore.set(monthKey, bucket);
      }
    }

    if (parsed.usageNotifies && typeof parsed.usageNotifies === "object") {
      for (const [id, n] of Object.entries(parsed.usageNotifies)) {
        if (
          n &&
          (n.targetType === "channel" || n.targetType === "dm") &&
          typeof n.targetId === "string" &&
          (n.frequency === "monthly" ||
            n.frequency === "weekly" ||
            n.frequency === "daily") &&
          typeof n.time === "string"
        ) {
          usageNotifyStore.set(id, {
            id,
            targetType: n.targetType,
            targetId: n.targetId,
            frequency: n.frequency,
            time: n.time,
            lastSentDate:
              typeof n.lastSentDate === "string" ? n.lastSentDate : undefined,
            skipIfEmpty:
              typeof n.skipIfEmpty === "boolean" ? n.skipIfEmpty : undefined,
          });
        }
      }
    }

    if (
      parsed.commandUsageDaily &&
      typeof parsed.commandUsageDaily === "object"
    ) {
      commandUsageDailyStore.clear();
      for (const [dateKey, rawMap] of Object.entries(parsed.commandUsageDaily)) {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dateKey) || !rawMap || typeof rawMap !== "object") {
          continue;
        }
        const cleaned: Record<string, number> = {};
        for (const [cmd, cnt] of Object.entries(rawMap)) {
          if (typeof cnt === "number" && cnt > 0) {
            cleaned[cmd] = Math.floor(cnt);
          }
        }
        if (Object.keys(cleaned).length > 0) {
          commandUsageDailyStore.set(dateKey, cleaned);
        }
      }
    }

    commandUsageTotalStore.clear();
    if (
      parsed.commandUsageTotal &&
      typeof parsed.commandUsageTotal === "object"
    ) {
      for (const [cmd, cnt] of Object.entries(parsed.commandUsageTotal)) {
        if (typeof cnt === "number" && cnt > 0) {
          commandUsageTotalStore.set(cmd, Math.floor(cnt));
        }
      }
    } else {
      for (const counts of commandUsageDailyStore.values()) {
        for (const [cmd, cnt] of Object.entries(counts)) {
          commandUsageTotalStore.set(
            cmd,
            (commandUsageTotalStore.get(cmd) ?? 0) + cnt,
          );
        }
      }
    }

    if (
      parsed.usageBudget &&
      typeof parsed.usageBudget === "object" &&
      typeof parsed.usageBudget.monthlyBudgetJpy === "number" &&
      parsed.usageBudget.monthlyBudgetJpy > 0
    ) {
      usageBudgetConfig = {
        monthlyBudgetJpy: Math.round(parsed.usageBudget.monthlyBudgetJpy),
        alertedMonth80:
          typeof parsed.usageBudget.alertedMonth80 === "string"
            ? parsed.usageBudget.alertedMonth80
            : undefined,
        alertedMonth100:
          typeof parsed.usageBudget.alertedMonth100 === "string"
            ? parsed.usageBudget.alertedMonth100
            : undefined,
      };
    }

    if (
      parsed.geminiBilling &&
      typeof parsed.geminiBilling === "object" &&
      typeof parsed.geminiBilling.enabled === "boolean"
    ) {
      const trimmedReason =
        typeof parsed.geminiBilling.reason === "string"
          ? parsed.geminiBilling.reason.trim() || undefined
          : undefined;
      const disabledGuilds: Record<string, GeminiBillingGuildOverride> = {};
      if (
        parsed.geminiBilling.disabledGuilds &&
        typeof parsed.geminiBilling.disabledGuilds === "object"
      ) {
        for (const [gid, ov] of Object.entries(
          parsed.geminiBilling.disabledGuilds,
        )) {
          if (!gid || !ov || typeof ov !== "object") continue;
          const r =
            typeof ov.reason === "string"
              ? ov.reason.trim() || undefined
              : undefined;
          disabledGuilds[gid] = {
            ...(r ? { reason: r } : {}),
            ...(typeof ov.updatedAt === "number"
              ? { updatedAt: ov.updatedAt }
              : {}),
            ...(typeof ov.updatedBy === "string"
              ? { updatedBy: ov.updatedBy }
              : {}),
          };
        }
      }
      geminiBillingConfig = {
        enabled: parsed.geminiBilling.enabled,
        ...(trimmedReason ? { reason: trimmedReason } : {}),
        ...(parsed.geminiBilling.autoStopOnBudget100 === true
          ? { autoStopOnBudget100: true }
          : {}),
        ...(typeof parsed.geminiBilling.updatedAt === "number"
          ? { updatedAt: parsed.geminiBilling.updatedAt }
          : {}),
        ...(typeof parsed.geminiBilling.updatedBy === "string"
          ? { updatedBy: parsed.geminiBilling.updatedBy }
          : {}),
        ...(Object.keys(disabledGuilds).length > 0 ? { disabledGuilds } : {}),
      };
    }

    if (
      parsed.usageTokenAlerts &&
      typeof parsed.usageTokenAlerts === "object"
    ) {
      usageTokenAlertStore.clear();
      for (const [id, raw] of Object.entries(parsed.usageTokenAlerts)) {
        if (
          raw &&
          typeof raw === "object" &&
          (raw.scope === "guild" || raw.scope === "user") &&
          (raw.period === "daily" || raw.period === "monthly") &&
          typeof raw.targetId === "string" &&
          raw.targetId.trim() &&
          typeof raw.maxTokens === "number" &&
          raw.maxTokens > 0
        ) {
          usageTokenAlertStore.set(id, {
            id,
            scope: raw.scope,
            targetId: raw.targetId.trim(),
            ...(typeof raw.targetLabel === "string" && raw.targetLabel.trim()
              ? { targetLabel: raw.targetLabel.trim() }
              : {}),
            period: raw.period,
            maxTokens: Math.round(raw.maxTokens),
            createdAt:
              typeof raw.createdAt === "number" ? raw.createdAt : Date.now(),
          });
        }
      }
    }
  },
});
