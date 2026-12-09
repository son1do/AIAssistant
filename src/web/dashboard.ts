import crypto from "node:crypto";
import fs from "node:fs";
import http, { type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { ApplicationCommandOptionType } from "discord.js";
import { getRegisteredSlashCommands } from "../commands/index.js";
import { config } from "../config.js";
import {
  getRecentActivityEvents,
  recordActivityEvent,
  subscribeActivityFeed,
} from "../discord/activityFeed.js";
import { externalApiBreaker } from "../discord/circuitBreaker.js";
import { GACHA_ITEMS } from "../discord/coinManager.js";
import { getEventRsvpGroups } from "../discord/eventManager.js";
import { runInMemoryCleanup } from "../discord/memoryCleanup.js";
import {
  applyPetDecay,
  determinePetPersonality,
  getPetLevelFromXp,
  getPetStageInfo,
  PET_PERSONALITY_INFO,
  PET_SPECIES_LABELS,
  PET_WEATHER_INFO,
} from "../discord/petManager.js";
import { renderPetCardGif } from "../discord/petRenderer.js";
import {
  calculatePriceAlertProgress,
  fetchMarketQuote,
} from "../discord/priceAlert.js";
import {
  collectMonthlyRecapData,
  formatMonthKey as formatRecapMonthKey,
  formatMonthLabel as formatRecapMonthLabel,
} from "../discord/recapGenerator.js";
import type { ActiveTempVcSnapshot } from "../discord/tempVc.js";
import {
  calculateLevelFromXp,
  getRankTitleForLevel,
  MAX_RANK_LEVEL,
  xpRequiredForLevel,
} from "../discord/rankSystem.js";
import {
  getRegisteredSchedulers,
  runSchedulerNow,
} from "../discord/schedulerRegistry.js";
import { evaluateScheduleCandidates } from "../discord/schedulePoll.js";
import {
  buildUsageCsv,
  estimateCounterCostUsd,
  estimateUsageCostUsd,
  formatMonthKey,
  getPreviousMonthKeyFromStr,
  type UsageExportType,
} from "../discord/usage.js";
import { resolveWatchTarget } from "../discord/watchNotifier.js";
import { findWeatherArea, WEATHER_AREAS } from "../discord/weatherAlert.js";
import {
  listLogFiles,
  readRecentLogLines,
  subscribeLogLine,
  summarizeRecentErrors,
  type LogFilterLevel,
} from "../logger.js";
import {
  addChannelMemory,
  addGuildCoins,
  addReminder,
  clearHistory,
  clearUsageBudgetConfig,
  flushPersistStateSync,
  getAllActivityGuildIds,
  getAllCommandUsageDaily,
  getAllCommandUsageTotal,
  getAllCountdowns,
  getAllDailyUsage,
  getAllDigests,
  getAllGitHubWatches,
  getAllGuildBirthdayConfigs,
  getAllGuildEvents,
  getAllGuildPets,
  getAllGuildRecapConfigs,
  getAllGuildUserXp,
  getAllMonthlyUsage,
  getAllPriceAlerts,
  getAllProgressionGuildIds,
  getAllQuakeAlerts,
  getAllReminders,
  getAllRssSubscriptions,
  getAllSchedulePolls,
  getAllScheduledAnnouncements,
  getAllSteamWatches,
  getAllTrackedTempVcs,
  getAllTrainAlerts,
  getAllUsageNotifies,
  getAllUsageTokenAlerts,
  getAllWatchSubscriptions,
  getAllWeatherAlerts,
  getBotPresenceConfig,
  getChannelMemories,
  getChannelModel,
  getChannelPersona,
  getChannelThinkingLevelKey,
  getDailyUsage,
  getDashboardChatSettingsSnapshot,
  getDashboardCommunityPostsSnapshot,
  getDashboardGamesSnapshot,
  getDashboardModerationSnapshot,
  getGuildActivityDaily,
  getGuildBirthdayConfig,
  getGuildBirthdays,
  getGuildCoinUser,
  getGuildCoinUsers,
  getGuildEvent,
  getGuildPet,
  getGuildPetHallOfFame,
  getGuildQuoteThreshold,
  getGuildRankConfig,
  getGuildSuggestion,
  getGuildTicketConfig,
  getGuildUserXp,
  getMonthlyUsage,
  getMutedChannels,
  getSchedulePoll,
  getTrackedTempVcMeta,
  getGeminiBillingConfig,
  getUsageBudgetConfig,
  getUsageNotify,
  muteChannel,
  PERSONA_PRESETS,
  removeChannelDigest,
  removeChannelMemory,
  removeChannelQuakeAlert,
  removeChannelSticky,
  removeChannelTranslateBridge,
  removeChannelWeatherAlert,
  removeCountdown,
  removeGitHubWatch,
  removeGuildAuditLogConfig,
  removeGuildAutoModConfig,
  removeGuildBirthday,
  removeGuildBirthdayConfig,
  removeGuildEvent,
  removeGuildQuote,
  removeGuildRecapConfig,
  removeGuildTempVcConfig,
  removeGuildTicketConfig,
  removeGuildWelcomeConfig,
  removeOgiriHallOfFameEntry,
  removePriceAlert,
  removeReminder,
  removeRssSubscription,
  removeScheduledAnnouncement,
  removeSchedulePoll,
  removeSteamWatch,
  removeTrackedTempVc,
  removeTrainAlert,
  removeUsageNotify,
  removeUsageTokenAlert,
  removeWatchSubscription,
  saveCountdown,
  saveGitHubWatch,
  saveGuildEvent,
  savePriceAlert,
  saveRssSubscription,
  saveScheduledAnnouncement,
  saveSchedulePoll,
  saveSteamWatch,
  saveTrainAlert,
  saveWatchSubscription,
  setBotPresenceConfig,
  setChannelCustomPersona,
  setChannelDigest,
  setChannelModel,
  setChannelPersonaPreset,
  setChannelQuakeAlert,
  setChannelSticky,
  setChannelThinkingLevel,
  setChannelTranslateBridge,
  setChannelWeatherAlert,
  setGuildAdminGuard,
  setGuildAuditLogConfig,
  setGuildAutoModConfig,
  setGuildBirthday,
  setGuildBirthdayConfig,
  setGuildRankConfig,
  setGuildQuoteThreshold,
  setGuildRecapConfig,
  setGuildTempVcConfig,
  setGuildTicketConfig,
  setGuildUserXp,
  setGuildWelcomeConfig,
  setGeminiBillingConfig,
  setGuildGeminiBillingDisabled,
  setUsageBudgetConfig,
  setUsageNotify,
  setUsageTokenAlert,
  unmuteChannel,
  updateChannelMemory,
  upsertGuildSuggestion,
} from "../state.js";
import {
  getBackupMaxGenerations,
  getErrorSummaryResetAt,
  isGuildSplitPersistenceEnabled,
  MAX_BACKUP_GENERATIONS_LIMIT,
  MIN_BACKUP_GENERATIONS,
  restoreStateFromParsed,
  setBackupMaxGenerations,
  setErrorSummaryResetAt,
  STATE_BACKUP_DIR,
  STATE_FILE_PATH,
  subscribeStateChange,
} from "../state/persistence.js";
import type {
  GuildSuggestionEntry,
  GuildSuggestStatus,
  PersistedState,
  PresenceActivityKind,
  ScheduledAnnouncementEmbed,
  ThinkingLevelKey,
  TranslateBridgePair,
  UsageNotifyConfig,
  UsageNotifyFrequency,
  UsageNotifyTargetType,
  UsageBucket,
  UsageTokenAlertPeriod,
  UsageTokenAlertRule,
  UsageTokenAlertScope,
} from "../state/types.js";
import { listStateBackups } from "../statePersistence.js";
import { DASHBOARD_HTML } from "./dashboardHtml.js";

const USD_TO_JPY = 150;
const MAX_BODY_BYTES = 64 * 1024;

export interface DashboardOptions {
  port: number;
  host?: string;
  token?: string;
  getClientStats?: () => {
    guilds: number;
    pingMs: number;
    botTag?: string;
    guildNames?: Record<string, string>;
    permissionChecks?: Array<{
      guildId: string;
      guildName: string;
      missing: string[];
    }>;
    textChannels?: Array<{
      id: string;
      name: string;
      guildId: string;
      guildName: string;
    }>;
    voiceChannels?: Array<{
      id: string;
      name: string;
      guildId: string;
      guildName: string;
    }>;
    roles?: Array<{
      id: string;
      name: string;
      guildId: string;
      guildName: string;
    }>;
  };
  onPresenceUpdated?: () => void;
  onTriggerMonitorPoll?: (
    kind: "watch" | "github" | "rss" | "steam",
  ) => Promise<{ checked: number; notified: number; errors: number }>;
  onSendAnnouncement?: (input: {
    channelId: string;
    content?: string;
    embed?: ScheduledAnnouncementEmbed;
  }) => Promise<void>;
  onResyncCommands?: () => Promise<{
    guildCount: number;
    commandCount: number;
  }>;
  onRunPlayground?: (input: {
    prompt: string;
    model?: string;
    systemInstruction?: string;
    thinkingLevel?: ThinkingLevelKey;
  }) => Promise<{ text: string; usedModel: string; latencyMs: number }>;
  resolveWatchTargetFn?: typeof resolveWatchTarget;
  onSuggestionUpdated?: (
    entry: GuildSuggestionEntry,
    options?: { notifyDiscord?: boolean },
  ) => Promise<{ messageUpdated: boolean; notified: boolean }>;
  onPostRolePanel?: (input: {
    channelId: string;
    title: string;
    description?: string;
    roles: Array<{ id: string; label?: string }>;
  }) => Promise<{ messageId: string; roleCount: number }>;
  onPostVerifyPanel?: (input: {
    channelId: string;
    roleId: string;
    title?: string;
    description?: string;
    challenge: boolean;
  }) => Promise<{ messageId: string; roleName: string }>;
  onRefreshSticky?: (channelId: string) => Promise<void>;
  onTestWelcome?: (input: {
    channelId: string;
    welcomeMessage?: string;
    leaveMessage?: string;
    sendLeave: boolean;
  }) => Promise<{ messageId: string; embedCount: number }>;
  onRemindEvent?: (input: {
    event: NonNullable<ReturnType<typeof getGuildEvent>>;
    message?: string;
    mentionJoined: boolean;
    mentionMaybe: boolean;
  }) => Promise<{ messageId: string; mentionedCount: number }>;
  fetchPriceQuoteFn?: (symbol: string) => Promise<{ price: number; currency: string }>;
  onTestUsageNotify?: (cfg: UsageNotifyConfig) => Promise<"sent" | "skipped">;
  getActiveTempVcs?: () => ActiveTempVcSnapshot[];
  onDeleteTempVc?: (
    channelId: string,
  ) => Promise<{ deletedDiscord: boolean; removedTracking: boolean }>;
  onCleanupEmptyTempVcs?: () => Promise<{
    checked: number;
    deleted: number;
    removedStale: number;
    skippedActive: number;
  }>;
  onPublishRecap?: (input: {
    guildId: string;
    guildName: string;
    channelId: string;
    monthKey: string;
    useAi: boolean;
    customEditorial?: string;
  }) => Promise<{ messageId: string; monthLabel: string }>;
}

export interface RunningDashboardServer {
  server: http.Server;
  url: string;
  port: number;
  close(): Promise<void>;
}

export interface DashboardServerHandle {
  server: http.Server;
  dispose(): void;
}

function sendJson(
  res: ServerResponse,
  statusCode: number,
  body: unknown,
): void {
  const payload = JSON.stringify(body);
  res.writeHead(statusCode, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(payload);
}

async function readJsonBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > MAX_BODY_BYTES) {
      throw new Error("Request body too large");
    }
    chunks.push(buf);
  }
  const raw = Buffer.concat(chunks).toString("utf8").trim();
  if (!raw) return {};
  return JSON.parse(raw);
}

function checkAuth(
  req: IncomingMessage,
  url: URL,
  token?: string,
): boolean {
  if (!token) return true;
  const authHeader = req.headers.authorization;
  if (authHeader === `Bearer ${token}`) return true;
  if (url.searchParams.get("token") === token) return true;
  return false;
}

function calcP95(samples: number[] | undefined): number {
  if (!samples || samples.length === 0) return 0;
  const sorted = [...samples].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return Math.round(sorted[idx]);
}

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
      usagePercent >= 100
        ? "exceeded"
        : usagePercent >= 80
          ? "warning"
          : "ok";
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

function buildPetsResponse(guildNames: Record<string, string>) {
  const now = Date.now();
  const active = getAllGuildPets().map((raw) => {
    const pet = applyPetDecay(raw, now);
    const level = getPetLevelFromXp(pet.xp);
    const stage = getPetStageInfo(pet.species, level, pet.evolutionRoute);
    const personality = determinePetPersonality(pet);
    const personalityMeta = PET_PERSONALITY_INFO[personality];
    const weatherMeta = pet.weatherCondition
      ? PET_WEATHER_INFO[pet.weatherCondition]
      : null;
    return {
      guildId: pet.guildId,
      guildName: guildNames[pet.guildId] ?? null,
      name: pet.name,
      species: pet.species,
      speciesLabel: PET_SPECIES_LABELS[pet.species],
      shiny: Boolean(pet.isShiny),
      level,
      xp: pet.xp,
      stageTitle: `${stage.emoji} ${stage.title}`,
      hunger: pet.hunger,
      happiness: pet.happiness,
      cleanliness: pet.cleanliness,
      isSick: Boolean(pet.isSick),
      personality: `${personalityMeta.emoji} ${personalityMeta.name}`,
      weather: weatherMeta ? `${weatherMeta.emoji} ${weatherMeta.label}` : "未設定",
      inAdventure: Boolean(pet.activeAdventure),
      adventureEndsAt: pet.activeAdventure?.endsAt ?? null,
    };
  });

  const guildIds = getAllProgressionGuildIds();
  const hallOfFame = guildIds
    .flatMap((gid) =>
      getGuildPetHallOfFame(gid).map((h) => ({
        guildId: gid,
        guildName: guildNames[gid] ?? null,
        generation: h.generation,
        name: h.name,
        species: h.species,
        speciesLabel: PET_SPECIES_LABELS[h.species],
        isShiny: Boolean(h.isShiny),
        finalLevel: h.level,
        graduatedAt: h.graduatedAt,
      })),
    )
    .sort((a, b) => b.graduatedAt - a.graduatedAt);

  return { active, hallOfFame };
}

function formatLocalDateKey(date: Date): string {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export interface RankCurvePoint {
  level: number;
  requiredXp: number;
  stepXp: number;
  title: string;
  roleId: string | null;
  achievedUsers: number;
  exactUsers: number;
}

export interface RankRewardMilestone {
  level: number;
  roleId: string;
  requiredXp: number;
  title: string;
  achievedUsers: number;
  estimatedMessages: number;
}

export interface RankCurveSummary {
  maxLevel: number;
  totalXpMembers: number;
  highestMemberLevel: number;
  points: RankCurvePoint[];
  rewardMilestones: RankRewardMilestone[];
}

const AVG_MESSAGE_XP_ESTIMATE = 20;

export function buildRankCurveSummary(
  roleRewards: Array<{ level: number; roleId: string }>,
  allXpUsers: Array<{ xp: number }>,
  explicitMaxLevel?: number,
): RankCurveSummary {
  const userLevels = allXpUsers.map((u) => calculateLevelFromXp(u.xp).level);
  const highestMemberLevel =
    userLevels.length > 0 ? Math.max(...userLevels) : 0;
  const highestRewardLevel =
    roleRewards.length > 0 ? Math.max(...roleRewards.map((r) => r.level)) : 0;
  const maxLevel = Math.min(
    MAX_RANK_LEVEL,
    Math.max(
      10,
      explicitMaxLevel ??
        Math.max(20, highestRewardLevel + 2, highestMemberLevel + 2),
    ),
  );

  const rewardMap = new Map<number, string>();
  for (const r of roleRewards) {
    if (r.level >= 1 && r.roleId) rewardMap.set(r.level, r.roleId);
  }

  const points: RankCurvePoint[] = [];
  for (let lv = 1; lv <= maxLevel; lv += 1) {
    const requiredXp = xpRequiredForLevel(lv);
    const prevXp = lv > 1 ? xpRequiredForLevel(lv - 1) : 0;
    let achievedUsers = 0;
    let exactUsers = 0;
    for (const ul of userLevels) {
      if (ul >= lv) achievedUsers += 1;
      if (ul === lv) exactUsers += 1;
    }
    points.push({
      level: lv,
      requiredXp,
      stepXp: lv > 1 ? requiredXp - prevXp : 0,
      title: getRankTitleForLevel(lv),
      roleId: rewardMap.get(lv) ?? null,
      achievedUsers,
      exactUsers,
    });
  }

  const rewardMilestones: RankRewardMilestone[] = [...roleRewards]
    .sort((a, b) => a.level - b.level)
    .map((r) => {
      const requiredXp = xpRequiredForLevel(r.level);
      const achievedUsers = userLevels.filter((ul) => ul >= r.level).length;
      return {
        level: r.level,
        roleId: r.roleId,
        requiredXp,
        title: getRankTitleForLevel(r.level),
        achievedUsers,
        estimatedMessages: Math.ceil(requiredXp / AVG_MESSAGE_XP_ESTIMATE),
      };
    });

  return {
    maxLevel,
    totalXpMembers: allXpUsers.length,
    highestMemberLevel,
    points,
    rewardMilestones,
  };
}

function buildCommunityResponse(
  guildIdParam: string | null,
  guildNames: Record<string, string>,
) {
  const allGuildIds = [
    ...new Set([
      ...Object.keys(guildNames),
      ...getAllProgressionGuildIds(),
      ...getAllActivityGuildIds(),
    ]),
  ];
  const guilds = allGuildIds.map((gid) => ({
    guildId: gid,
    guildName: guildNames[gid] ?? gid,
  }));

  const selectedGuildId =
    guildIdParam && allGuildIds.includes(guildIdParam)
      ? guildIdParam
      : (allGuildIds[0] ?? null);

  if (!selectedGuildId) {
    return {
      guilds: [],
      selectedGuildId: null,
      topCoins: [],
      topXp: [],
      knownUsers: [],
      rankConfig: null,
      rankCurve: null,
      activity14d: [],
      totalMessages14d: 0,
    };
  }

  const allCoinUsers = getGuildCoinUsers(selectedGuildId);
  const allXpUsers = getAllGuildUserXp(selectedGuildId);

  const topCoins = [...allCoinUsers]
    .sort((a, b) => b.balance - a.balance)
    .slice(0, 10)
    .map((u) => ({
      userId: u.userId,
      userName: u.userName,
      balance: u.balance,
      totalEarned: u.totalEarned,
    }));

  const topXp = [...allXpUsers]
    .sort((a, b) => b.xp - a.xp)
    .slice(0, 10)
    .map((u) => ({
      userId: u.userId,
      userName: u.userName,
      xp: u.xp,
      level: calculateLevelFromXp(u.xp).level,
    }));

  const knownUserMap = new Map<
    string,
    { userId: string; userName: string; balance: number; xp: number; level: number }
  >();
  for (const u of allCoinUsers) {
    knownUserMap.set(u.userId, {
      userId: u.userId,
      userName: u.userName || u.userId,
      balance: u.balance,
      xp: 0,
      level: 1,
    });
  }
  for (const u of allXpUsers) {
    const existing = knownUserMap.get(u.userId);
    const level = calculateLevelFromXp(u.xp).level;
    if (existing) {
      existing.xp = u.xp;
      existing.level = level;
      if (u.userName && existing.userName === u.userId) {
        existing.userName = u.userName;
      }
    } else {
      knownUserMap.set(u.userId, {
        userId: u.userId,
        userName: u.userName || u.userId,
        balance: 0,
        xp: u.xp,
        level,
      });
    }
  }
  const knownUsers = [...knownUserMap.values()].sort((a, b) =>
    a.userName.localeCompare(b.userName),
  );

  const dailyMap = getGuildActivityDaily(selectedGuildId);
  const activity14d: Array<{ date: string; count: number }> = [];
  const today = new Date();
  let totalMessages14d = 0;
  for (let i = 13; i >= 0; i--) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    const key = formatLocalDateKey(d);
    const count = dailyMap[key]?.messages ?? 0;
    totalMessages14d += count;
    activity14d.push({ date: key, count });
  }

  const rawRankCfg = getGuildRankConfig(selectedGuildId);
  const rankConfig = {
    notifyLevelUp: rawRankCfg.notifyLevelUp,
    notifyChannelId: rawRankCfg.notifyChannelId ?? null,
    roleRewards: Object.entries(rawRankCfg.roleRewards ?? {})
      .map(([lv, roleId]) => ({ level: Number(lv), roleId }))
      .filter((r) => Number.isFinite(r.level) && r.roleId)
      .sort((a, b) => a.level - b.level),
  };

  const rankCurve = buildRankCurveSummary(rankConfig.roleRewards, allXpUsers);

  return {
    guilds,
    selectedGuildId,
    topCoins,
    topXp,
    knownUsers,
    rankConfig,
    rankCurve,
    activity14d,
    totalMessages14d,
  };
}

const monitorLastCheckMap = new Map<
  string,
  { checkedAt: number; checked: number; notified: number; errors: number }
>();

const MONITOR_META: Array<{
  kind: string;
  label: string;
  canManualPoll: boolean;
  breakerPrefixes: string[];
}> = [
  { kind: "watch", label: "🎬 YouTube / Twitch", canManualPoll: true, breakerPrefixes: ["watch:"] },
  { kind: "github", label: "🐙 GitHub", canManualPoll: true, breakerPrefixes: ["github"] },
  { kind: "rss", label: "📰 RSS フィード", canManualPoll: true, breakerPrefixes: ["rss"] },
  { kind: "steam", label: "🎮 Steam セール", canManualPoll: true, breakerPrefixes: ["steam"] },
  { kind: "weather", label: "🌤️ 天気アラート", canManualPoll: false, breakerPrefixes: ["weather"] },
  { kind: "quake", label: "🌋 地震速報", canManualPoll: false, breakerPrefixes: ["quake"] },
  { kind: "train", label: "🚃 電車遅延", canManualPoll: false, breakerPrefixes: ["train"] },
  { kind: "price", label: "💹 価格アラート", canManualPoll: false, breakerPrefixes: ["price"] },
];

function buildMonitorsResponse() {
  const watch = getAllWatchSubscriptions().map((s) => ({
      id: s.id,
      channelId: s.channelId,
      platform: s.platform,
      targetId: s.targetId,
      displayName: s.displayName,
      url: s.url,
      lastItemId: s.lastItemId ?? null,
      isLive: Boolean(s.isLive),
      includeShorts: s.includeShorts !== false,
      includeLive: s.includeLive !== false,
      mentionRoleId: s.mentionRoleId ?? null,
      createdAt: s.createdAt,
      label: `[${s.platform}] ${s.displayName} (${s.targetId})`,
      detail:
        s.platform === "youtube"
          ? `Shorts: ${s.includeShorts === false ? "除外" : "含む"} / 配信: ${s.includeLive === false ? "除外" : "含む"}${s.mentionRoleId ? " / ロール通知あり" : ""}`
          : `${s.isLive ? "🔴 配信中" : "⚪ オフライン"}${s.mentionRoleId ? " / ロール通知あり" : ""}`,
    }));
  const github = getAllGitHubWatches().map((g) => ({
      id: g.id,
      channelId: g.channelId,
      label: `${g.repo} (${g.mode})`,
      detail: g.lastItemId ?? "未同期",
    }));
  const rss = getAllRssSubscriptions().map((r) => ({
      id: r.id,
      channelId: r.channelId,
      label: r.title || r.feedUrl,
      detail: r.feedUrl,
    }));
  const steam = getAllSteamWatches().map((s) => ({
      id: s.id,
      channelId: s.channelId,
      label: `${s.name} (AppID: ${s.appId})`,
      detail:
        s.lastDiscountPercent !== undefined
          ? `-${s.lastDiscountPercent}%`
          : "監視中",
    }));
  const weather = getAllWeatherAlerts().map((w) => ({
      id: w.channelId,
      channelId: w.channelId,
      label: w.areaName,
      detail: `朝予報: ${w.morningReportHour ?? 7}時`,
    }));
  const quake = getAllQuakeAlerts().map((q) => ({
      id: q.channelId,
      channelId: q.channelId,
      label: `震度${q.minScale / 10}以上`,
      detail: q.prefectureFilter || "全国",
    }));
  const train = getAllTrainAlerts().map((t) => ({
      id: t.id,
      channelId: t.channelId,
      label: t.lineName,
      detail: t.commuteOnly ? "朝のみ(6-10時)" : "終日",
    }));
  const price = getAllPriceAlerts().map((p) => {
      const progress =
        typeof p.lastPrice === "number" && p.lastPrice > 0
          ? calculatePriceAlertProgress(p.lastPrice, p.targetPrice, p.direction)
          : null;
      return {
        id: p.id,
        channelId: p.channelId,
        symbol: p.symbol,
        displayName: p.displayName,
        targetPrice: p.targetPrice,
        currency: p.currency,
        direction: p.direction,
        lastPrice: p.lastPrice ?? null,
        lastCheckedAt: p.lastCheckedAt ?? null,
        progress,
        label: `${p.displayName} (${p.symbol})`,
        detail: `${p.targetPrice} ${p.currency} ${p.direction === "above" ? "以上" : "以下"}`,
      };
    });

  const countsByKind: Record<string, number> = {
    watch: watch.length,
    github: github.length,
    rss: rss.length,
    steam: steam.length,
    weather: weather.length,
    quake: quake.length,
    train: train.length,
    price: price.length,
  };
  const allBreakers = externalApiBreaker.getAllStatuses();
  const health = MONITOR_META.map((meta) => {
    const matched = allBreakers.filter((b) =>
      meta.breakerPrefixes.some((p) => b.key.toLowerCase().startsWith(p)),
    );
    const openBreaker = matched.find((b) => b.state === "open");
    const consecutiveFailures = matched.reduce(
      (s, b) => s + b.consecutiveFailures,
      0,
    );
    const totalSkipped = matched.reduce((s, b) => s + b.totalSkipped, 0);
    const lastErrorMessage =
      matched.find((b) => b.lastErrorMessage)?.lastErrorMessage ?? null;
    const lastCheck = monitorLastCheckMap.get(meta.kind) ?? null;
    return {
      kind: meta.kind,
      label: meta.label,
      count: countsByKind[meta.kind] ?? 0,
      canManualPoll: meta.canManualPoll,
      breakerState: openBreaker ? "open" : "closed",
      breakerKeys: matched.map((b) => b.key),
      consecutiveFailures,
      totalSkipped,
      lastErrorMessage,
      lastCheckAt: lastCheck?.checkedAt ?? null,
      lastCheckSummary: lastCheck
        ? {
            checked: lastCheck.checked,
            notified: lastCheck.notified,
            errors: lastCheck.errors,
          }
        : null,
    };
  });

  return {
    watch,
    github,
    rss,
    steam,
    weather,
    quake,
    train,
    price,
    health,
    weatherAreas: WEATHER_AREAS.map((a) => ({ key: a.key, name: a.name })),
  };
}

function buildTasksResponse() {
  return {
    reminders: getAllReminders()
      .sort((a, b) => a.remindAt - b.remindAt)
      .map((r) => ({
        id: r.id,
        channelId: r.channelId,
        message: r.message,
        fireAt: r.remindAt,
        repeatLabel: r.repeat ?? null,
      })),
    digests: getAllDigests().map((d) => ({
      channelId: d.channelId,
      time: d.time,
      topic: d.topic,
      location: d.lastSentDate ? `最終送信: ${d.lastSentDate}` : null,
    })),
    scheduledAnnouncements: getAllScheduledAnnouncements().map((s) => ({
      id: s.id,
      channelId: s.channelId,
      sendAt: s.sendAt,
      title: s.embed?.title || null,
      content: s.content || s.embed?.description || "",
      rawContent: s.content || "",
      embedTitle: s.embed?.title || "",
      embedDescription: s.embed?.description || "",
      hasEmbed: Boolean(s.embed),
    })),
    mutedChannels: getMutedChannels(),
  };
}

function buildAiSettingsResponse() {
  const chat = getDashboardChatSettingsSnapshot();
  const mod = getDashboardModerationSnapshot();
  const channelIds = [
    ...new Set([
      ...Object.keys(chat.models),
      ...Object.keys(chat.personas),
      ...Object.keys(chat.thinkingLevels),
      ...Object.keys(chat.translateBridges),
      ...Object.keys(mod.stickies),
    ]),
  ].sort();

  const channels = channelIds.map((channelId) => {
    const chPersona = chat.personas[channelId];
    const matchedPresetKey = chPersona
      ? Object.entries(PERSONA_PRESETS).find(
          ([, p]) => p.instruction === chPersona.instruction,
        )?.[0] ?? "custom"
      : null;
    return {
      channelId,
      model: chat.models[channelId] ?? null,
      persona: chPersona?.label ?? null,
      personaPreset: matchedPresetKey,
      personaInstruction: chPersona?.instruction ?? null,
      thinkingLevel: chat.thinkingLevels[channelId] ?? null,
      translateBridge: chat.translateBridges[channelId]?.pair ?? null,
      stickyTitle:
        mod.stickies[channelId]?.title ??
        (mod.stickies[channelId] ? "固定案内" : null),
      stickyContent: mod.stickies[channelId]?.content ?? null,
      stickyCooldownSec: mod.stickies[channelId]?.cooldownSec ?? null,
    };
  });

  const personaPresets = Object.entries(PERSONA_PRESETS).map(([key, p]) => ({
    key,
    label: p.label,
    instruction: p.instruction,
  }));

  const memories = Object.entries(chat.memories).flatMap(([channelId, list]) =>
    list.map((m) => ({
      channelId,
      id: m.id,
      text: m.text,
      addedBy: m.addedBy,
      createdAt: m.createdAt,
    })),
  );

  const conversations = chat.conversations.sort(
    (a, b) => b.messageCount - a.messageCount,
  );

  return {
    channels,
    memories,
    conversations,
    personaPresets,
    defaultModel: config.geminiModel,
  };
}

function buildMemberProfilesResponse(
  rawQuery: string | null,
  guildNames: Record<string, string>,
) {
  const query = (rawQuery ?? "").trim().toLowerCase();
  const totalGachaItems = GACHA_ITEMS.length;
  const urIds = new Set(
    GACHA_ITEMS.filter((i) => i.rarity === "UR").map((i) => i.id),
  );

  interface AggMember {
    userId: string;
    name: string;
    guildSet: Set<string>;
    totalCoins: number;
    totalEarnedCoins: number;
    gachaItemSet: Set<string>;
    gachaUrSet: Set<string>;
    titleSet: Set<string>;
    maxLevel: number;
    totalXp: number;
    totalMessages: number;
    birthdays: Array<{
      guildName: string;
      month: number;
      day: number;
      repeat: "yearly" | "once";
      note: string | null;
    }>;
    aiRequests: number;
    aiTokens: number;
    aiRequestsThisMonth: number;
    ogiriPlays: number;
    ogiriWins: number;
    ogiriBestScore: number;
    rankingPlays: number;
    rankingWins: number;
    rankingBestPoints: number;
    synchroPlays: number;
    synchroMatches: number;
  }

  const map = new Map<string, AggMember>();
  const ensure = (userId: string, name?: string, guildId?: string): AggMember => {
    let m = map.get(userId);
    if (!m) {
      m = {
        userId,
        name: name?.trim() || userId,
        guildSet: new Set(),
        totalCoins: 0,
        totalEarnedCoins: 0,
        gachaItemSet: new Set(),
        gachaUrSet: new Set(),
        titleSet: new Set(),
        maxLevel: 0,
        totalXp: 0,
        totalMessages: 0,
        birthdays: [],
        aiRequests: 0,
        aiTokens: 0,
        aiRequestsThisMonth: 0,
        ogiriPlays: 0,
        ogiriWins: 0,
        ogiriBestScore: 0,
        rankingPlays: 0,
        rankingWins: 0,
        rankingBestPoints: 0,
        synchroPlays: 0,
        synchroMatches: 0,
      };
      map.set(userId, m);
    } else if (name?.trim() && m.name === m.userId) {
      m.name = name.trim();
    }
    if (guildId) {
      m.guildSet.add(guildNames[guildId] ?? guildId);
    }
    return m;
  };

  for (const gid of getAllProgressionGuildIds()) {
    for (const u of getGuildCoinUsers(gid)) {
      const m = ensure(u.userId, u.userName, gid);
      m.totalCoins += u.balance;
      m.totalEarnedCoins += u.totalEarned;
      for (const [itemId, cnt] of Object.entries(u.collection ?? {})) {
        if (cnt > 0) {
          m.gachaItemSet.add(itemId);
          if (urIds.has(itemId)) m.gachaUrSet.add(itemId);
        }
      }
      for (const title of u.ownedTitles ?? []) {
        m.titleSet.add(title);
      }
    }
    for (const u of getAllGuildUserXp(gid)) {
      const m = ensure(u.userId, u.userName, gid);
      const lv = calculateLevelFromXp(u.xp).level;
      if (lv > m.maxLevel) m.maxLevel = lv;
      m.totalXp += u.xp;
      m.totalMessages += u.messages;
    }
  }

  const posts = getDashboardCommunityPostsSnapshot();
  for (const [gid, list] of Object.entries(posts.birthdays)) {
    const gName = guildNames[gid] ?? gid;
    for (const b of list) {
      const m = ensure(b.userId, b.userName, gid);
      m.birthdays.push({
        guildName: gName,
        month: b.month,
        day: b.day,
        repeat: b.repeat === "once" ? "once" : "yearly",
        note: b.note ?? null,
      });
    }
  }

  const currentMonthKey = formatMonthKey(new Date());
  for (const [monthKey, bucket] of getAllMonthlyUsage()) {
    for (const [uid, uc] of Object.entries(bucket.byUser ?? {})) {
      const m = ensure(uid, uc.name);
      m.aiRequests += uc.requests;
      m.aiTokens += uc.totalTokens;
      if (monthKey === currentMonthKey) {
        m.aiRequestsThisMonth += uc.requests;
      }
    }
  }

  const games = getDashboardGamesSnapshot();
  for (const [gid, guildMap] of Object.entries(games.ogiriStats)) {
    for (const [uid, s] of Object.entries(guildMap)) {
      const m = ensure(uid, s.name, gid);
      m.ogiriPlays += s.roundsPlayed;
      m.ogiriWins += s.wins;
      m.ogiriBestScore = Math.max(m.ogiriBestScore, s.bestScore);
    }
  }
  for (const [gid, guildMap] of Object.entries(games.rankingStats)) {
    for (const [uid, s] of Object.entries(guildMap)) {
      const m = ensure(uid, s.name, gid);
      m.rankingPlays += s.gamesPlayed;
      m.rankingWins += s.wins;
      m.rankingBestPoints = Math.max(m.rankingBestPoints, s.totalPoints);
    }
  }
  for (const [gid, srv] of Object.entries(games.synchroStats)) {
    for (const [uid, s] of Object.entries(srv.users ?? {})) {
      const m = ensure(uid, s.name, gid);
      m.synchroPlays += s.rounds;
      m.synchroMatches += s.majorityHits;
    }
  }

  const allProfiles = [...map.values()].map((m) => {
    const gachaUnique = m.gachaItemSet.size;
    const gachaPercent =
      totalGachaItems > 0
        ? Math.round((gachaUnique / totalGachaItems) * 100)
        : 0;
    const gamePlays = m.ogiriPlays + m.rankingPlays + m.synchroPlays;
    const activityScore =
      m.totalXp + m.aiRequests * 30 + gamePlays * 40 + m.totalCoins * 0.2;
    return {
      userId: m.userId,
      name: m.name,
      guilds: [...m.guildSet],
      totalCoins: m.totalCoins,
      totalEarnedCoins: m.totalEarnedCoins,
      gachaUnique,
      gachaTotal: totalGachaItems,
      gachaPercent,
      gachaUrCount: m.gachaUrSet.size,
      titleCount: m.titleSet.size,
      maxLevel: m.maxLevel,
      totalXp: m.totalXp,
      totalMessages: m.totalMessages,
      birthdays: m.birthdays,
      aiRequests: m.aiRequests,
      aiTokens: m.aiTokens,
      aiRequestsThisMonth: m.aiRequestsThisMonth,
      games: {
        totalPlays: gamePlays,
        ogiriPlays: m.ogiriPlays,
        ogiriWins: m.ogiriWins,
        ogiriBestScore: m.ogiriBestScore,
        rankingPlays: m.rankingPlays,
        rankingWins: m.rankingWins,
        rankingBestPoints: m.rankingBestPoints,
        synchroPlays: m.synchroPlays,
        synchroMatches: m.synchroMatches,
      },
      activityScore,
    };
  });

  const filtered = query
    ? allProfiles.filter(
        (p) =>
          p.name.toLowerCase().includes(query) ||
          p.userId.toLowerCase().includes(query) ||
          p.guilds.some((g) => g.toLowerCase().includes(query)),
      )
    : allProfiles;

  filtered.sort(
    (a, b) => b.activityScore - a.activityScore || a.name.localeCompare(b.name),
  );

  return {
    query: rawQuery?.trim() ?? "",
    totalMembers: allProfiles.length,
    matchedCount: filtered.length,
    members: filtered.slice(0, 50).map(({ activityScore: _score, ...rest }) => rest),
  };
}

function buildGamesResponse(guildNames: Record<string, string>) {
  const games = getDashboardGamesSnapshot();
  const todayKey = formatLocalDateKey(new Date());

  // 戦績リーダーボード横断集計
  const playerMap = new Map<
    string,
    {
      userId: string;
      name: string;
      ogiriPlays: number;
      ogiriAvg: number;
      rankingPlays: number;
      rankingBest: number;
      synchroPlays: number;
      synchroMatches: number;
    }
  >();

  const ensurePlayer = (userId: string, name: string) => {
    const existing = playerMap.get(userId);
    if (existing) {
      if (name && existing.name === userId) existing.name = name;
      return existing;
    }
    const created = {
      userId,
      name: name || userId,
      ogiriPlays: 0,
      ogiriAvg: 0,
      rankingPlays: 0,
      rankingBest: 0,
      synchroPlays: 0,
      synchroMatches: 0,
    };
    playerMap.set(userId, created);
    return created;
  };

  for (const guildMap of Object.values(games.ogiriStats)) {
    for (const [uid, s] of Object.entries(guildMap)) {
      const p = ensurePlayer(uid, s.name);
      p.ogiriPlays += s.roundsPlayed;
      if (s.roundsPlayed > 0) {
        p.ogiriAvg = Math.round((s.totalScore / s.roundsPlayed) * 10) / 10;
      }
    }
  }
  for (const guildMap of Object.values(games.rankingStats)) {
    for (const [uid, s] of Object.entries(guildMap)) {
      const p = ensurePlayer(uid, s.name);
      p.rankingPlays += s.gamesPlayed;
      p.rankingBest = Math.max(p.rankingBest, s.totalPoints);
    }
  }
  for (const srv of Object.values(games.synchroStats)) {
    for (const [uid, s] of Object.entries(srv.users ?? {})) {
      const p = ensurePlayer(uid, s.name);
      p.synchroPlays += s.rounds;
      p.synchroMatches += s.majorityHits;
    }
  }

  const leaderboard = [...playerMap.values()]
    .sort(
      (a, b) =>
        b.ogiriPlays +
        b.rankingPlays +
        b.synchroPlays -
        (a.ogiriPlays + a.rankingPlays + a.synchroPlays),
    )
    .slice(0, 15);

  // ガチャコレクション & UR 所持状況
  const totalGachaItems = GACHA_ITEMS.length;
  const urIds = new Set(
    GACHA_ITEMS.filter((i) => i.rarity === "UR").map((i) => i.id),
  );
  const gachaCollections = getAllProgressionGuildIds()
    .flatMap((gid) =>
      getGuildCoinUsers(gid)
        .filter(
          (u) =>
            Object.keys(u.collection ?? {}).length > 0 ||
            (u.ownedTitles?.length ?? 0) > 0,
        )
        .map((u) => {
          const ownedIds = Object.keys(u.collection ?? {});
          const urCount = ownedIds.filter((id) => urIds.has(id)).length;
          return {
            guildId: gid,
            guildName: guildNames[gid] ?? gid,
            userId: u.userId,
            userName: u.userName,
            uniqueCount: ownedIds.length,
            totalItems: totalGachaItems,
            completionPercent:
              totalGachaItems > 0
                ? Math.round((ownedIds.length / totalGachaItems) * 100)
                : 0,
            urCount,
            titles: u.ownedTitles ?? [],
            equippedTitle: u.equippedTitle ?? null,
          };
        }),
    )
    .sort((a, b) => b.uniqueCount - a.uniqueCount)
    .slice(0, 20);

  // 本日の AI おみくじ結果
  const todayFortunes = games.dailyFortunes
    .filter((f) => f.dateKey === todayKey)
    .map((f) => ({
      userId: f.userId,
      rank: f.rank,
      summary: f.headline,
      luckyItem: f.luckyItem,
      luckyColor: f.luckyColor,
    }));

  const ogiriHallOfFame = Object.entries(games.ogiriHallOfFame)
    .flatMap(([scopeId, list]) =>
      list.map((e) => ({
        scopeId,
        guildName: guildNames[scopeId] ?? scopeId,
        author: e.author,
        userId: e.userId,
        topic: e.topic,
        answer: e.answer,
        score: e.score,
        tsukkomi: e.tsukkomi,
        judgeLabel: e.judgeLabel,
        photoUrl: e.photoUrl ?? null,
        createdAt: e.createdAt,
      })),
    )
    .sort((a, b) => b.score - a.score || b.createdAt - a.createdAt);

  // コイン経済サマリー＆サーバー別流通量
  const itemRarityMap = new Map<string, string>(
    GACHA_ITEMS.map((i) => [i.id, i.rarity]),
  );
  const rarityCounts: Record<string, number> = {};
  let totalCirculatingCoins = 0;
  let totalEarnedCoins = 0;
  let totalHolders = 0;
  let totalGachaPulls = 0;

  const economyByGuild = getAllProgressionGuildIds()
    .map((gid) => {
      const users = getGuildCoinUsers(gid);
      if (users.length === 0) return null;
      let circulating = 0;
      let earned = 0;
      let pulls = 0;
      let gachaPctSum = 0;
      let topUser = users[0];
      for (const u of users) {
        circulating += u.balance;
        earned += u.totalEarned;
        if (u.balance > topUser.balance) topUser = u;
        const colEntries = Object.entries(u.collection ?? {});
        const ownedUnique = colEntries.filter(([, cnt]) => cnt > 0).length;
        if (totalGachaItems > 0) {
          gachaPctSum += (ownedUnique / totalGachaItems) * 100;
        }
        for (const [itemId, cnt] of colEntries) {
          if (cnt <= 0) continue;
          pulls += cnt;
          const rarity = itemRarityMap.get(itemId) ?? "OTHER";
          rarityCounts[rarity] = (rarityCounts[rarity] ?? 0) + cnt;
        }
      }
      totalCirculatingCoins += circulating;
      totalEarnedCoins += earned;
      totalHolders += users.length;
      totalGachaPulls += pulls;
      return {
        guildId: gid,
        guildName: guildNames[gid] ?? gid,
        holders: users.length,
        circulatingCoins: circulating,
        earnedCoins: earned,
        avgCoins: Math.round(circulating / users.length),
        topHolderName: topUser.userName,
        topHolderCoins: topUser.balance,
        avgGachaPercent: Math.round(gachaPctSum / users.length),
        gachaPulls: pulls,
      };
    })
    .filter((x): x is NonNullable<typeof x> => x !== null)
    .sort((a, b) => b.circulatingCoins - a.circulatingCoins);

  const rarityOrder = ["UR", "SSR", "SR", "R", "N"];
  const rarityBreakdown = Object.entries(rarityCounts)
    .map(([rarity, count]) => ({
      rarity,
      count,
      sharePercent:
        totalGachaPulls > 0 ? Math.round((count / totalGachaPulls) * 100) : 0,
    }))
    .sort((a, b) => {
      const ia = rarityOrder.indexOf(a.rarity);
      const ib = rarityOrder.indexOf(b.rarity);
      return (ia === -1 ? 99 : ia) - (ib === -1 ? 99 : ib);
    });

  const coinEconomy = {
    totalCirculatingCoins,
    totalEarnedCoins,
    totalHolders,
    avgCoinsPerHolder:
      totalHolders > 0 ? Math.round(totalCirculatingCoins / totalHolders) : 0,
    totalGachaPulls,
    rarityBreakdown,
    byGuild: economyByGuild,
  };

  return {
    leaderboard,
    gachaCollections,
    coinEconomy,
    todayFortunes,
    todayKey,
    ogiriHallOfFame,
  };
}

export interface DashboardSuggestionSummaryItem {
  id: string;
  guildId: string;
  guildName: string;
  number: number;
  content: string;
  authorName: string;
  status: GuildSuggestStatus;
  upvotes: number;
  downvotes: number;
  score: number;
  createdAt: number;
}

export interface DashboardSuggestionStats {
  total: number;
  openCount: number;
  reviewingCount: number;
  pendingCount: number;
  acceptedCount: number;
  declinedCount: number;
  decidedCount: number;
  acceptanceRate: number | null;
  overallAcceptanceRate: number;
  totalUpvotes: number;
  totalDownvotes: number;
  topRated: Array<{
    id: string;
    guildId: string;
    guildName: string;
    number: number;
    content: string;
    authorName: string;
    status: GuildSuggestStatus;
    upvotes: number;
    downvotes: number;
    score: number;
    createdAt: number;
  }>;
}

export function buildSuggestionStats(
  suggestions: DashboardSuggestionSummaryItem[],
): DashboardSuggestionStats {
  let openCount = 0;
  let reviewingCount = 0;
  let acceptedCount = 0;
  let declinedCount = 0;
  let totalUpvotes = 0;
  let totalDownvotes = 0;

  for (const s of suggestions) {
    if (s.status === "open") openCount += 1;
    else if (s.status === "reviewing") reviewingCount += 1;
    else if (s.status === "accepted") acceptedCount += 1;
    else if (s.status === "declined") declinedCount += 1;
    totalUpvotes += s.upvotes;
    totalDownvotes += s.downvotes;
  }

  const total = suggestions.length;
  const pendingCount = openCount + reviewingCount;
  const decidedCount = acceptedCount + declinedCount;
  const acceptanceRate =
    decidedCount > 0 ? Math.round((acceptedCount / decidedCount) * 1000) / 10 : null;
  const overallAcceptanceRate =
    total > 0 ? Math.round((acceptedCount / total) * 1000) / 10 : 0;

  const topRated = [...suggestions]
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      if (b.upvotes !== a.upvotes) return b.upvotes - a.upvotes;
      return b.createdAt - a.createdAt;
    })
    .slice(0, 5)
    .map((s) => ({
      id: s.id,
      guildId: s.guildId,
      guildName: s.guildName,
      number: s.number,
      content: s.content,
      authorName: s.authorName,
      status: s.status,
      upvotes: s.upvotes,
      downvotes: s.downvotes,
      score: s.score,
      createdAt: s.createdAt,
    }));

  return {
    total,
    openCount,
    reviewingCount,
    pendingCount,
    acceptedCount,
    declinedCount,
    decidedCount,
    acceptanceRate,
    overallAcceptanceRate,
    totalUpvotes,
    totalDownvotes,
    topRated,
  };
}

export interface DashboardBirthdayItem {
  guildId: string;
  guildName: string;
  userId: string;
  userName: string;
  month: number;
  day: number;
  repeat: "yearly" | "once";
  note: string | null;
}

export interface DashboardBirthdayCalendarEntry extends DashboardBirthdayItem {
  isToday: boolean;
  daysUntil: number;
}

export interface DashboardBirthdayCalendarMonth {
  month: number;
  isCurrentMonth: boolean;
  isNextMonth: boolean;
  count: number;
  entries: DashboardBirthdayCalendarEntry[];
}

export interface DashboardBirthdayCalendar {
  currentMonth: number;
  currentDay: number;
  nextMonth: number;
  totalCount: number;
  thisMonthCount: number;
  nextMonthCount: number;
  months: DashboardBirthdayCalendarMonth[];
  upcoming: DashboardBirthdayCalendarEntry[];
}

function getJstYmd(now: Date): { year: number; month: number; day: number } {
  const jst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return {
    year: jst.getUTCFullYear(),
    month: jst.getUTCMonth() + 1,
    day: jst.getUTCDate(),
  };
}

function calcDaysUntilBirthday(
  todayYear: number,
  todayMonth: number,
  todayDay: number,
  month: number,
  day: number,
): number {
  const todayUtc = Date.UTC(todayYear, todayMonth - 1, todayDay);
  let targetUtc = Date.UTC(todayYear, month - 1, day);
  if (targetUtc < todayUtc) {
    targetUtc = Date.UTC(todayYear + 1, month - 1, day);
  }
  return Math.round((targetUtc - todayUtc) / 86_400_000);
}

export function buildBirthdayCalendar(
  birthdays: DashboardBirthdayItem[],
  now: Date = new Date(),
): DashboardBirthdayCalendar {
  const { year, month: currentMonth, day: currentDay } = getJstYmd(now);
  const nextMonth = (currentMonth % 12) + 1;

  const byMonth = new Map<number, DashboardBirthdayCalendarEntry[]>();
  for (let m = 1; m <= 12; m += 1) {
    byMonth.set(m, []);
  }

  const allEntries: DashboardBirthdayCalendarEntry[] = [];
  for (const b of birthdays) {
    if (b.month < 1 || b.month > 12) continue;
    const daysUntil = calcDaysUntilBirthday(
      year,
      currentMonth,
      currentDay,
      b.month,
      b.day,
    );
    const entry: DashboardBirthdayCalendarEntry = {
      ...b,
      isToday: b.month === currentMonth && b.day === currentDay,
      daysUntil,
    };
    byMonth.get(b.month)?.push(entry);
    allEntries.push(entry);
  }

  const months: DashboardBirthdayCalendarMonth[] = [];
  for (let m = 1; m <= 12; m += 1) {
    const entries = (byMonth.get(m) ?? []).sort((a, b) => {
      if (a.day !== b.day) return a.day - b.day;
      return a.userName.localeCompare(b.userName, "ja");
    });
    months.push({
      month: m,
      isCurrentMonth: m === currentMonth,
      isNextMonth: m === nextMonth,
      count: entries.length,
      entries,
    });
  }

  const upcoming = [...allEntries]
    .sort((a, b) => {
      if (a.daysUntil !== b.daysUntil) return a.daysUntil - b.daysUntil;
      return a.userName.localeCompare(b.userName, "ja");
    })
    .slice(0, 6);

  return {
    currentMonth,
    currentDay,
    nextMonth,
    totalCount: allEntries.length,
    thisMonthCount: months[currentMonth - 1]?.count ?? 0,
    nextMonthCount: months[nextMonth - 1]?.count ?? 0,
    months,
    upcoming,
  };
}

function buildGuildAdminResponse(
  guildNames: Record<string, string>,
  activeTempVcsOverride?: ActiveTempVcSnapshot[],
) {
  const chat = getDashboardChatSettingsSnapshot();
  const mod = getDashboardModerationSnapshot();
  const posts = getDashboardCommunityPostsSnapshot();
  const guardSet = new Set(chat.adminGuardGuildIds);

  const guildIds = [
    ...new Set([
      ...Object.keys(guildNames),
      ...chat.adminGuardGuildIds,
      ...Object.keys(mod.auditLogs),
      ...Object.keys(mod.autoMods),
      ...Object.keys(mod.tempVcs),
      ...Object.keys(mod.ticketConfigs),
      ...Object.keys(mod.welcomes),
    ]),
  ];

  const guilds = guildIds.map((guildId) => ({
    guildId,
    guildName: guildNames[guildId] ?? guildId,
    adminGuard: guardSet.has(guildId),
    auditLogChannelId: mod.auditLogs[guildId]?.logChannelId ?? null,
    autoModEnabled: Boolean(mod.autoMods[guildId]),
    tempVcLobbyId: mod.tempVcs[guildId]?.lobbyChannelId ?? null,
    tempVcNameTemplate: mod.tempVcs[guildId]?.nameTemplate ?? null,
    tempVcUserLimit: mod.tempVcs[guildId]?.userLimit ?? null,
    ticketEnabled: Boolean(mod.ticketConfigs[guildId]),
    ticketSupportRoleId: mod.ticketConfigs[guildId]?.supportRoleId ?? null,
    ticketLogChannelId: mod.ticketConfigs[guildId]?.logChannelId ?? null,
    ticketCounter: mod.ticketConfigs[guildId]?.counter ?? 0,
    welcomeChannelId: mod.welcomes[guildId]?.channelId ?? null,
    welcomeMessage: mod.welcomes[guildId]?.welcomeMessage ?? null,
    welcomeLeaveMessage: mod.welcomes[guildId]?.leaveMessage ?? null,
    welcomeSendLeave: Boolean(mod.welcomes[guildId]?.sendLeave),
    quoteThreshold: getGuildQuoteThreshold(guildId),
  }));

  const suggestions = posts.suggestions
    .sort((a, b) => b.createdAt - a.createdAt)
    .map((s) => ({
      id: s.id,
      guildId: s.guildId,
      guildName: guildNames[s.guildId] ?? s.guildId,
      number: s.number,
      content: s.title ? `${s.title}: ${s.body}` : s.body,
      authorName: s.anonymous ? "匿名" : s.authorName,
      status: s.status,
      reviewNote: s.reviewNote ?? null,
      reviewedBy: s.reviewedBy ?? null,
      upvotes: s.upvotes.length,
      downvotes: s.downvotes.length,
      score: s.upvotes.length - s.downvotes.length,
      createdAt: s.createdAt,
    }));

  const suggestionStats = buildSuggestionStats(suggestions);

  const quotes = Object.entries(posts.quotes)
    .flatMap(([scopeId, list]) =>
      list.map((q) => ({
        scopeId,
        guildName: guildNames[scopeId] ?? scopeId,
        id: q.id,
        authorName: q.authorName,
        content: q.content,
        stars: q.stars,
        savedAt: q.savedAt,
      })),
    )
    .sort((a, b) => b.savedAt - a.savedAt);

  const events = getAllGuildEvents()
    .sort((a, b) => a.eventAt - b.eventAt)
    .map((e) => {
      const groups = getEventRsvpGroups(e);
      return {
        id: e.id,
        guildId: e.guildId ?? "",
        guildName: (e.guildId && guildNames[e.guildId]) || e.guildId || "-",
        channelId: e.channelId,
        title: e.title,
        description: e.description ?? null,
        capacity: e.capacity ?? null,
        startsAt: e.eventAt,
        closed: Boolean(e.closed),
        goingCount: groups.joined.length,
        maybeCount: groups.maybe.length,
        declinedCount: groups.declined.length,
        rsvps: groups,
      };
    });

  const birthdays: DashboardBirthdayItem[] = Object.entries(posts.birthdays).flatMap(([gid, list]) =>
    list.map((b) => ({
      guildId: gid,
      guildName: guildNames[gid] ?? gid,
      userId: b.userId,
      userName: b.userName,
      month: b.month,
      day: b.day,
      repeat: b.repeat === "once" ? "once" : "yearly",
      note: b.note ?? null,
    })),
  );

  const birthdayCalendar = buildBirthdayCalendar(birthdays);

  const birthdayConfigs = getAllGuildBirthdayConfigs().map((c) => ({
    guildId: c.guildId,
    guildName: guildNames[c.guildId] ?? c.guildId,
    channelId: c.channelId,
    hour: c.hour,
    mentionRoleId: c.mentionRoleId ?? null,
  }));

  const countdowns = getAllCountdowns().map((c) => ({
    id: c.id,
    channelId: c.channelId,
    title: c.title,
    targetDate: c.targetDate,
    notifyMode: c.mode,
    hour: c.hour,
    note: c.note ?? null,
  }));

  const schedulePolls = getAllSchedulePolls()
    .sort((a, b) => Number(a.closed) - Number(b.closed) || b.createdAt - a.createdAt)
    .map((p) => {
      const evaluated = evaluateScheduleCandidates(p);
      const respondents = Object.values(p.responses).map((r) => r.name);
      const bestCandidates = evaluated.filter((c) => c.isBest).map((c) => c.label);
      return {
        id: p.id,
        guildId: p.guildId ?? null,
        guildName: p.guildId ? (guildNames[p.guildId] ?? p.guildId) : "-",
        channelId: p.channelId,
        title: p.title,
        note: p.note ?? null,
        closed: p.closed,
        createdAt: p.createdAt,
        respondentCount: respondents.length,
        respondents,
        bestCandidates,
        candidates: evaluated.map((c) => ({
          label: c.label,
          okCount: c.okUsers.length,
          maybeCount: c.maybeUsers.length,
          ngCount: c.ngUsers.length,
          okUsers: c.okUsers,
          maybeUsers: c.maybeUsers,
          ngUsers: c.ngUsers,
          score: c.score,
          isAllOk: c.isAllOk,
          isBest: c.isBest,
        })),
      };
    });

  const recapConfigs = getAllGuildRecapConfigs().map((c) => ({
    guildId: c.guildId,
    guildName: guildNames[c.guildId] ?? c.guildId,
    channelId: c.channelId,
    hour: c.hour,
    lastSentMonth: c.lastSentMonth ?? null,
  }));

  const trainAlerts = getAllTrainAlerts().map((t) => ({
    id: t.id,
    channelId: t.channelId,
    lineName: t.lineName,
    commuteOnly: t.commuteOnly,
    mentionRoleId: t.mentionRoleId ?? null,
    wasDelayed: Boolean(t.wasDelayed),
  }));

  const activeTempVcs: ActiveTempVcSnapshot[] = activeTempVcsOverride
    ? activeTempVcsOverride
    : getAllTrackedTempVcs().map((channelId) => {
        const meta = getTrackedTempVcMeta(channelId);
        const gid = meta?.guildId ?? "";
        return {
          channelId,
          channelName: `#${channelId}`,
          guildId: gid,
          guildName: (gid && guildNames[gid]) || gid || "不明",
          ownerId: meta?.ownerId ?? null,
          ownerName: meta?.ownerName ?? null,
          createdAt: meta?.createdAt ?? null,
          humanCount: 0,
          botCount: 0,
          totalMembers: 0,
          userLimit: null,
          isEmpty: true,
          exists: true,
        };
      });

  return {
    guilds,
    activeTempVcs,
    suggestions,
    suggestionStats,
    quotes,
    events,
    birthdays,
    birthdayCalendar,
    birthdayConfigs,
    recapConfigs,
    trainAlerts,
    countdowns,
    schedulePolls,
  };
}

function buildEnvChecklist() {
  const maskSecret = (present: boolean) => (present ? "••••••••" : "未設定");
  return [
    {
      key: "DISCORD_TOKEN",
      label: "Discord Bot トークン",
      required: true,
      secret: true,
      configured: Boolean(config.discordToken),
      displayValue: maskSecret(Boolean(config.discordToken)),
      hint: "Discord Bot のログインに必須",
    },
    {
      key: "GEMINI_API_KEY",
      label: "Gemini API キー",
      required: true,
      secret: true,
      configured: Boolean(config.geminiApiKey),
      displayValue: maskSecret(Boolean(config.geminiApiKey)),
      hint: "Gemini AI 応答・要約・画像生成に必須",
    },
    {
      key: "GEMINI_MODEL",
      label: "メイン Gemini モデル",
      required: false,
      secret: false,
      configured: Boolean(process.env.GEMINI_MODEL?.trim()),
      displayValue: config.geminiModel,
      hint: "既定モデル ID",
    },
    {
      key: "GEMINI_FALLBACK_MODELS",
      label: "フォールバックモデル",
      required: false,
      secret: false,
      configured: config.geminiFallbackModels.length > 0,
      displayValue: config.geminiFallbackModels.join(", ") || "なし",
      hint: "429 / 503 発生時の自動切替先",
    },
    {
      key: "DASHBOARD_TOKEN",
      label: "ダッシュボード認証トークン",
      required: false,
      secret: true,
      configured: Boolean(config.dashboardToken),
      displayValue: maskSecret(Boolean(config.dashboardToken)),
      hint: "設定すると管理画面 API に Bearer / クエリ認証を要求",
    },
    {
      key: "DASHBOARD_PORT",
      label: "ダッシュボード待受設定",
      required: false,
      secret: false,
      configured: Boolean(config.dashboardPort),
      displayValue: config.dashboardPort
        ? `${config.dashboardHost}:${config.dashboardPort}`
        : "未設定",
      hint: "ローカル Web 管理画面のホスト・ポート",
    },
    {
      key: "GITHUB_TOKEN",
      label: "GitHub API トークン",
      required: false,
      secret: true,
      configured: Boolean(config.githubToken),
      displayValue: maskSecret(Boolean(config.githubToken)),
      hint: "設定すると /monitor github のレート上限が 60→5000回/時 に拡張",
    },
    {
      key: "BOT_OWNER_ID",
      label: "Bot オーナー ID",
      required: false,
      secret: false,
      configured: Boolean(config.botOwnerId),
      displayValue: config.botOwnerId ? "設定済み" : "未設定",
      hint: "/admin 等のオーナー限定操作に利用",
    },
    {
      key: "DISCORD_GUILD_ID",
      label: "コマンド登録対象サーバー",
      required: false,
      secret: false,
      configured: config.discordGuildIds.length > 0,
      displayValue:
        config.discordGuildIds.length > 0
          ? `指定 ${config.discordGuildIds.length} サーバー`
          : "全参加サーバーへ自動登録",
      hint: "未指定時は参加中の全サーバーへ自動同期",
    },
    {
      key: "ENABLE_GUILD_MEMBERS_INTENT",
      label: "GuildMembers Intent",
      required: false,
      secret: false,
      configured: config.enableGuildMembersIntent,
      displayValue: config.enableGuildMembersIntent ? "ON" : "OFF",
      hint: "ウェルカム＆退出通知 (/welcome) を動かす場合は ON 推奨",
    },
    {
      key: "STATE_SPLIT_BY_GUILD",
      label: "ギルド別ステート分離保存",
      required: false,
      secret: false,
      configured: isGuildSplitPersistenceEnabled(),
      displayValue: isGuildSplitPersistenceEnabled()
        ? "ON (data/guilds/*.json)"
        : "OFF (単一 state.json)",
      hint: "大規模運用時のファイル分離永続化モード",
    },
    {
      key: "SYSTEM_INSTRUCTION",
      label: "既定システムプロンプト",
      required: false,
      secret: false,
      configured: Boolean(process.env.SYSTEM_INSTRUCTION?.trim()),
      displayValue: process.env.SYSTEM_INSTRUCTION?.trim()
        ? "カスタム設定"
        : "デフォルト",
      hint: "チャンネル別ペルソナ未設定時のベース人格",
    },
  ];
}

function describeDashboardAuditAction(
  method: string,
  pathname: string,
): { category: string; label: string } {
  if (pathname === "/api/ops/backup/restore") {
    return { category: "復元", label: "バックアップから復元" };
  }
  if (pathname === "/api/ops/backup/config") {
    return { category: "バックアップ", label: "バックアップ保存世代数設定" };
  }
  if (pathname === "/api/ops/backup") {
    return { category: "バックアップ", label: "手動バックアップ作成" };
  }
  if (pathname === "/api/ops/announce") {
    return { category: "アナウンス", label: "アナウンス送信 / 予約投稿" };
  }
  if (pathname === "/api/ops/role-panel") {
    return { category: "Discord投稿", label: "ロールパネル投稿" };
  }
  if (pathname === "/api/ops/resync-commands") {
    return { category: "運用", label: "スラッシュコマンド再同期" };
  }
  if (pathname.startsWith("/api/ops/schedulers/")) {
    return { category: "運用", label: "スケジューラー手動即時実行" };
  }
  if (pathname === "/api/logs/error-summary/reset") {
    return { category: "ログ", label: "エラー履歴サマリーをリセット" };
  }
  if (pathname === "/api/ops/presence") {
    return { category: "運用", label: "Bot プレゼンス変更" };
  }
  if (pathname === "/api/ops/poll") {
    return { category: "監視", label: "監視手動チェック実行" };
  }
  if (pathname === "/api/ops/poll-batch") {
    return { category: "監視", label: "選択監視の一括テスト実行" };
  }
  if (pathname === "/api/ops/cleanup") {
    return { category: "運用", label: "インメモリ掃除実行" };
  }
  if (pathname === "/api/circuit-breaker/reset") {
    return { category: "障害対応", label: "サーキットブレーカーリセット" };
  }
  if (pathname === "/api/usage/budget") {
    return { category: "コスト", label: "月間予算設定変更" };
  }
  if (pathname.startsWith("/api/usage/notifies")) {
    return { category: "コスト", label: "使用量定期通知 (/usage notify) 操作" };
  }
  if (pathname.startsWith("/api/usage/token-alerts")) {
    return { category: "コスト", label: "サーバー／ユーザー別トークン上限アラート操作" };
  }
  if (pathname.startsWith("/api/gemini/billing")) {
    return { category: "コスト", label: "Gemini API 課金機能切替・自動停止設定" };
  }
  if (pathname === "/api/ops/verify-panel") {
    return { category: "サーバー管理", label: "認証パネル (/verify) 投稿" };
  }
  if (pathname === "/api/guild-admin/import") {
    return { category: "サーバー管理", label: "サーバー設定 JSON インポート／複製" };
  }
  if (pathname.startsWith("/api/games/ogiri-hof/")) {
    return { category: "ゲーム", label: "大喜利 殿堂入り削除" };
  }
  if (pathname === "/api/guild-admin/quote-config") {
    return { category: "サーバー管理", label: "名言クリップしきい値設定" };
  }
  if (pathname.startsWith("/api/guild-admin/recap")) {
    return { category: "サーバー管理", label: "月間ハイライト新聞 (/recap) 設定・発行" };
  }
  if (pathname.startsWith("/api/guild-admin/train-alerts")) {
    return { category: "サーバー管理", label: "電車遅延アラート (/train) 操作" };
  }
  if (pathname.startsWith("/api/guild-admin/tempvcs")) {
    return { category: "サーバー管理", label: "稼働中 TempVC 削除／クリーンアップ" };
  }
  if (pathname === "/api/guild-admin/welcome/test") {
    return { category: "サーバー管理", label: "ウェルカムメッセージ テスト送信" };
  }
  if (
    pathname.startsWith("/api/guild-admin/events/") &&
    pathname.endsWith("/remind")
  ) {
    return { category: "サーバー管理", label: "イベント告知・リマインド送信" };
  }
  if (pathname.startsWith("/api/ai/playground")) {
    return { category: "AI試運転", label: pathname.endsWith("/compare") ? "AI プレイグラウンド A/B 比較" : "AI プレイグラウンド実行" };
  }
  if (pathname.startsWith("/api/ai-settings/")) {
    return { category: "AI設定", label: `AI・チャンネル設定変更 (${pathname.slice("/api/ai-settings/".length)})` };
  }
  if (pathname.startsWith("/api/guild-admin/")) {
    return { category: "サーバー設定", label: `サーバー管理変更 (${pathname.slice("/api/guild-admin/".length)})` };
  }
  if (pathname.startsWith("/api/community/")) {
    return { category: "コミュニティ", label: pathname.includes("adjust") ? "コイン・XP・レベル手動調整" : "ロール報酬設定変更" };
  }
  if (pathname.startsWith("/api/monitors")) {
    return {
      category: "監視",
      label: method === "DELETE" ? "監視登録を削除" : pathname.includes("options") ? "監視詳細設定を更新" : "監視を新規登録",
    };
  }
  if (pathname.startsWith("/api/tasks")) {
    return {
      category: "タスク",
      label: method === "DELETE"
        ? "タスク / 予約 / ミュート削除"
        : pathname.endsWith("/send-now")
          ? "予約投稿を即時送信"
          : "タスク / 予約投稿を登録・編集",
    };
  }
  if (pathname.startsWith("/api/memories")) {
    return {
      category: "記憶メモ",
      label: method === "DELETE" ? "記憶メモを削除" : "記憶メモを追加・更新・インポート",
    };
  }
  if (pathname.startsWith("/api/suggestions/")) {
    return { category: "意見箱", label: "意見箱ステータス・コメント更新" };
  }
  if (pathname.startsWith("/api/quotes/")) {
    return { category: "削除", label: "名言を削除" };
  }
  if (pathname.startsWith("/api/history/")) {
    return { category: "削除", label: "チャンネル会話履歴リセット" };
  }
  return { category: method === "DELETE" ? "削除" : "設定変更", label: `${method} ${pathname}` };
}

export interface CommandTrendItem {
  feature: string;
  current7d: number;
  previous7d: number;
  delta: number;
  growthPercent: number | null;
  status: "new" | "rising" | "falling" | "steady";
}

export interface CommandTrendsSummary {
  totalCurrent7d: number;
  totalPrevious7d: number;
  overallDelta: number;
  overallGrowthPercent: number | null;
  dailySeries14d: Array<{ date: string; count: number }>;
  risingTop: CommandTrendItem[];
  fallingTop: CommandTrendItem[];
  allTrends: CommandTrendItem[];
}

export function buildCommandTrends(
  perDayMerged: Map<string, Map<string, number>>,
  now: Date = new Date(),
): CommandTrendsSummary {
  const current7Keys = new Set<string>();
  const previous7Keys = new Set<string>();
  const dailySeries14d: Array<{ date: string; count: number }> = [];

  for (let i = 13; i >= 0; i--) {
    const d = new Date(now);
    d.setDate(now.getDate() - i);
    const key = formatLocalDateKey(d);
    if (i < 7) current7Keys.add(key);
    else previous7Keys.add(key);

    const dayMap = perDayMerged.get(key);
    let daySum = 0;
    if (dayMap) {
      for (const cnt of dayMap.values()) {
        if (cnt > 0) daySum += cnt;
      }
    }
    dailySeries14d.push({ date: key, count: daySum });
  }

  const featureCur = new Map<string, number>();
  const featurePrev = new Map<string, number>();
  let totalCurrent7d = 0;
  let totalPrevious7d = 0;

  for (const key of current7Keys) {
    const dayMap = perDayMerged.get(key);
    if (!dayMap) continue;
    for (const [feat, cnt] of dayMap.entries()) {
      if (cnt <= 0) continue;
      featureCur.set(feat, (featureCur.get(feat) ?? 0) + cnt);
      totalCurrent7d += cnt;
    }
  }
  for (const key of previous7Keys) {
    const dayMap = perDayMerged.get(key);
    if (!dayMap) continue;
    for (const [feat, cnt] of dayMap.entries()) {
      if (cnt <= 0) continue;
      featurePrev.set(feat, (featurePrev.get(feat) ?? 0) + cnt);
      totalPrevious7d += cnt;
    }
  }

  const allFeatures = new Set<string>([
    ...featureCur.keys(),
    ...featurePrev.keys(),
  ]);
  const allTrends: CommandTrendItem[] = [];
  for (const feature of allFeatures) {
    const current7d = featureCur.get(feature) ?? 0;
    const previous7d = featurePrev.get(feature) ?? 0;
    const delta = current7d - previous7d;
    const growthPercent =
      previous7d > 0
        ? Math.round((delta / previous7d) * 1000) / 10
        : null;
    const status: CommandTrendItem["status"] =
      previous7d === 0 && current7d > 0
        ? "new"
        : delta > 0
          ? "rising"
          : delta < 0
            ? "falling"
            : "steady";
    allTrends.push({
      feature,
      current7d,
      previous7d,
      delta,
      growthPercent,
      status,
    });
  }

  const risingTop = allTrends
    .filter((t) => t.delta > 0)
    .sort((a, b) => b.delta - a.delta || b.current7d - a.current7d)
    .slice(0, 5);
  const fallingTop = allTrends
    .filter((t) => t.delta < 0)
    .sort((a, b) => a.delta - b.delta || b.previous7d - a.previous7d)
    .slice(0, 5);

  const overallDelta = totalCurrent7d - totalPrevious7d;
  const overallGrowthPercent =
    totalPrevious7d > 0
      ? Math.round((overallDelta / totalPrevious7d) * 1000) / 10
      : null;

  return {
    totalCurrent7d,
    totalPrevious7d,
    overallDelta,
    overallGrowthPercent,
    dailySeries14d,
    risingTop,
    fallingTop,
    allTrends: allTrends.sort(
      (a, b) => Math.abs(b.delta) - Math.abs(a.delta) || b.current7d - a.current7d,
    ),
  };
}

function buildCommandAnalyticsResponse() {
  const windowDays = 30;
  const today = new Date();
  const validDateKeys = new Set<string>();
  for (let i = 0; i < windowDays; i++) {
    const d = new Date(today);
    d.setDate(today.getDate() - i);
    validDateKeys.add(formatLocalDateKey(d));
  }

  // 日別コマンド実行記録と Gemini 使用量 byFeature をマージ（同日同コマンドは max で二重計上防止）
  const perDayMerged = new Map<string, Map<string, number>>();
  for (const [dateKey, counts] of getAllCommandUsageDaily()) {
    if (!validDateKeys.has(dateKey)) continue;
    const dayMap = perDayMerged.get(dateKey) ?? new Map<string, number>();
    for (const [feat, cnt] of Object.entries(counts)) {
      dayMap.set(feat, Math.max(dayMap.get(feat) ?? 0, cnt));
    }
    perDayMerged.set(dateKey, dayMap);
  }
  for (const [dateKey, bucket] of getAllDailyUsage()) {
    if (!validDateKeys.has(dateKey)) continue;
    const dayMap = perDayMerged.get(dateKey) ?? new Map<string, number>();
    for (const [feat, counter] of Object.entries(bucket.byFeature ?? {})) {
      dayMap.set(feat, Math.max(dayMap.get(feat) ?? 0, counter.requests));
    }
    perDayMerged.set(dateKey, dayMap);
  }

  const agg = new Map<string, { count: number; lastUsedDate: string }>();
  let totalExecutions30d = 0;
  for (const [dateKey, dayMap] of perDayMerged.entries()) {
    for (const [feat, cnt] of dayMap.entries()) {
      if (cnt <= 0) continue;
      totalExecutions30d += cnt;
      const existing = agg.get(feat);
      if (existing) {
        existing.count += cnt;
        if (dateKey > existing.lastUsedDate) existing.lastUsedDate = dateKey;
      } else {
        agg.set(feat, { count: cnt, lastUsedDate: dateKey });
      }
    }
  }

  const ranking = [...agg.entries()]
    .map(([feature, v]) => ({
      feature,
      count: v.count,
      sharePercent:
        totalExecutions30d > 0
          ? Math.round((v.count / totalExecutions30d) * 100)
          : 0,
      lastUsedDate: v.lastUsedDate,
    }))
    .sort((a, b) => b.count - a.count || b.lastUsedDate.localeCompare(a.lastUsedDate))
    .slice(0, 30);

  const registered = buildCommandsResponse();
  const usedSlashSet = new Set(
    [...agg.keys()]
      .filter((k) => k.startsWith("/"))
      .map((k) => k.slice(1).toLowerCase()),
  );
  const unused30d = registered
    .filter((c) => !usedSlashSet.has(c.name.toLowerCase()))
    .map((c) => ({
      name: c.name,
      description: c.description,
      subcommandCount: c.subcommands.length,
    }));

  // 累計（全期間）集計: 永続化累計 + 全月別 byFeature + 30日集計の最大値で二重計上を防ぎつつ網羅
  const lastUsedAllTime = new Map<string, string>();
  for (const [dateKey, counts] of getAllCommandUsageDaily()) {
    for (const [feat, cnt] of Object.entries(counts)) {
      if (cnt <= 0) continue;
      const prev = lastUsedAllTime.get(feat);
      if (!prev || dateKey > prev) lastUsedAllTime.set(feat, dateKey);
    }
  }
  for (const [dateKey, bucket] of getAllDailyUsage()) {
    for (const [feat, counter] of Object.entries(bucket.byFeature ?? {})) {
      if (counter.requests <= 0) continue;
      const prev = lastUsedAllTime.get(feat);
      if (!prev || dateKey > prev) lastUsedAllTime.set(feat, dateKey);
    }
  }
  const monthlyFeatureSum = new Map<string, number>();
  for (const [monthKey, bucket] of getAllMonthlyUsage()) {
    for (const [feat, counter] of Object.entries(bucket.byFeature ?? {})) {
      if (counter.requests <= 0) continue;
      monthlyFeatureSum.set(
        feat,
        (monthlyFeatureSum.get(feat) ?? 0) + counter.requests,
      );
      if (!lastUsedAllTime.has(feat)) {
        lastUsedAllTime.set(feat, monthKey);
      }
    }
  }

  const totalCmdMap = getAllCommandUsageTotal();
  const allTimeCounts = new Map<string, number>();
  const allKeys = new Set<string>([
    ...Object.keys(totalCmdMap),
    ...monthlyFeatureSum.keys(),
    ...agg.keys(),
  ]);
  let totalExecutionsAllTime = 0;
  for (const feat of allKeys) {
    const cnt = Math.max(
      totalCmdMap[feat] ?? 0,
      monthlyFeatureSum.get(feat) ?? 0,
      agg.get(feat)?.count ?? 0,
    );
    if (cnt <= 0) continue;
    allTimeCounts.set(feat, cnt);
    totalExecutionsAllTime += cnt;
  }

  const rankingAllTime = [...allTimeCounts.entries()]
    .map(([feature, count]) => ({
      feature,
      count,
      sharePercent:
        totalExecutionsAllTime > 0
          ? Math.round((count / totalExecutionsAllTime) * 100)
          : 0,
      lastUsedDate: lastUsedAllTime.get(feature) ?? "-",
    }))
    .sort((a, b) => b.count - a.count || b.lastUsedDate.localeCompare(a.lastUsedDate))
    .slice(0, 30);

  const usedSlashAllTimeSet = new Set(
    [...allTimeCounts.keys()]
      .filter((k) => k.startsWith("/"))
      .map((k) => k.slice(1).toLowerCase()),
  );
  const unusedAllTime = registered
    .filter((c) => !usedSlashAllTimeSet.has(c.name.toLowerCase()))
    .map((c) => ({
      name: c.name,
      description: c.description,
      subcommandCount: c.subcommands.length,
    }));

  const unused30dDetailed = unused30d.map((u) => {
    const slashKey = `/${u.name}`;
    const lastUsed = lastUsedAllTime.get(slashKey) ?? null;
    const neverUsed = !usedSlashAllTimeSet.has(u.name.toLowerCase());
    return {
      ...u,
      lastUsedDate: lastUsed,
      neverUsed,
    };
  });
  const dormantCount = unused30dDetailed.filter((u) => !u.neverUsed).length;
  const neverUsedCount = unusedAllTime.length;
  const activeCommandCount = registered.length - unused30d.length;
  const activeCommandCountAllTime = registered.length - unusedAllTime.length;
  const coveragePercent30d =
    registered.length > 0
      ? Math.round((activeCommandCount / registered.length) * 1000) / 10
      : 0;
  const coveragePercentAllTime =
    registered.length > 0
      ? Math.round((activeCommandCountAllTime / registered.length) * 1000) / 10
      : 0;
  const trends = buildCommandTrends(perDayMerged, today);

  return {
    windowDays,
    totalExecutions30d,
    totalExecutionsAllTime,
    totalRegisteredCommands: registered.length,
    activeCommandCount,
    activeCommandCountAllTime,
    coveragePercent30d,
    coveragePercentAllTime,
    dormantCount,
    neverUsedCount,
    ranking,
    rankingAllTime,
    unused30d: unused30dDetailed,
    unusedAllTime,
    trends,
  };
}

function buildCommandsResponse() {
  return getRegisteredSlashCommands()
    .map((cmd) => {
      const json = cmd.data.toJSON() as {
        name: string;
        description: string;
        options?: Array<{
          name: string;
          description?: string;
          type: number;
          options?: Array<{ name: string; description?: string; type: number }>;
        }>;
      };
      const subcommands: Array<{ path: string; description: string }> = [];
      for (const opt of json.options ?? []) {
        if (opt.type === ApplicationCommandOptionType.SubcommandGroup) {
          for (const sub of opt.options ?? []) {
            if (sub.type === ApplicationCommandOptionType.Subcommand) {
              subcommands.push({
                path: `/${json.name} ${opt.name} ${sub.name}`,
                description: sub.description ?? "",
              });
            }
          }
        } else if (opt.type === ApplicationCommandOptionType.Subcommand) {
          subcommands.push({
            path: `/${json.name} ${opt.name}`,
            description: opt.description ?? "",
          });
        }
      }
      return {
        name: json.name,
        description: json.description,
        subcommands,
      };
    })
    .sort((a, b) => a.name.localeCompare(b.name));
}

const STATE_SECTION_LABELS: Record<string, string> = {
  usageDaily: "📊 API 日別使用量",
  usageMonthly: "📊 API 月別使用量",
  commandUsageDaily: "📚 コマンド日別実行履歴",
  commandUsageTotal: "📚 コマンド累計実行数",
  usageNotifies: "🔔 使用量定期通知設定",
  usageBudget: "💴 月間予算設定",
  geminiBilling: "💳 Gemini API 課金制御",
  guildActivityDaily: "📈 サーバー日別発言統計",
  guildCoins: "🪙 コイン・ガチャ図鑑",
  guildUserXp: "⭐ XP・レベル",
  guildRankConfigs: "🎖️ ランク報酬設定",
  guildPets: "🐾 ペット状態",
  guildPetHallOfFame: "🏛️ ペット殿堂入り",
  memories: "🧠 チャンネル記憶メモ",
  personas: "🎭 チャンネル別ペルソナ",
  models: "🤖 チャンネル別モデル",
  thinkingLevels: "💭 思考レベル設定",
  chatThreads: "🧵 専用チャットスレッド",
  mutedChannels: "🔕 ミュートチャンネル",
  adminGuardGuilds: "🛡️ 管理者ガード",
  translateBridges: "🌐 翻訳ブリッジ",
  reminders: "⏰ リマインダー",
  digests: "📰 デイリーダイジェスト",
  scheduledAnnouncements: "📢 予約アナウンス",
  watchSubscriptions: "🎬 YouTube/Twitch 監視",
  githubWatches: "🐙 GitHub 監視",
  rssSubscriptions: "📰 RSS 購読",
  steamWatches: "🎮 Steam セール監視",
  weatherAlerts: "🌤️ 天気アラート",
  priceAlerts: "💹 価格アラート",
  quakeAlerts: "🌋 地震速報",
  trainAlerts: "🚃 電車遅延アラート",
  guildQuotes: "⭐ 名言集",
  guildQuoteConfigs: "⭐ 名言しきい値設定",
  guildSuggestions: "📮 意見箱投稿",
  guildSuggestConfigs: "📮 意見箱設定",
  guildEvents: "📅 イベント",
  schedulePolls: "📆 日程調整投票",
  guildBirthdays: "🎂 誕生日一覧",
  guildBirthdayConfigs: "🎂 誕生日お祝い設定",
  countdowns: "⏳ カウントダウン",
  guildRecapConfigs: "📰 月間ハイライト新聞",
  guildAuditLogs: "🪵 監査ログ設定",
  guildAutoMods: "🤖 AutoMod 設定",
  guildTempVcs: "🔊 TempVC 設定",
  tempVcChannels: "🔊 一時VC一覧",
  guildTicketConfigs: "🎫 チケット設定",
  stickyMessages: "📌 固定メッセージ",
  guildWelcomes: "👋 ウェルカム設定",
  botPresence: "🎮 Bot ステータス設定",
  ogiriStats: "🎭 大喜利戦績",
  ogiriHallOfFame: "🎭 大喜利殿堂入り",
  rankingStats: "🏆 ランキング戦績",
  synchroStats: "🤝 シンクロ戦績",
  dailyFortunes: "⛩️ おみくじ履歴",
};

function buildStateStorageBreakdown(backupsTotalKb: number) {
  let totalBytes = 0;
  let parsed: Record<string, unknown> = {};
  try {
    if (fs.existsSync(STATE_FILE_PATH)) {
      const raw = fs.readFileSync(STATE_FILE_PATH, "utf8");
      totalBytes = Buffer.byteLength(raw, "utf8");
      const json = JSON.parse(raw) as unknown;
      if (json && typeof json === "object" && !Array.isArray(json)) {
        parsed = json as Record<string, unknown>;
      }
    }
  } catch {
    // ignore parse error and return empty breakdown
  }

  const rawEntries = Object.entries(parsed).map(([key, value]) => {
    const bytes = Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");
    const entryCount = Array.isArray(value)
      ? value.length
      : value && typeof value === "object"
        ? Object.keys(value as Record<string, unknown>).length
        : 1;
    return { key, bytes, entryCount };
  });

  const sumSectionBytes = rawEntries.reduce((s, e) => s + e.bytes, 0);
  const denom = Math.max(1, sumSectionBytes, totalBytes);
  const sections = rawEntries
    .map((e) => {
      const sizeKb = Number((e.bytes / 1024).toFixed(2));
      const sharePercent = Math.round((e.bytes / denom) * 1000) / 10;
      return {
        key: e.key,
        label: STATE_SECTION_LABELS[e.key] ?? e.key,
        bytes: e.bytes,
        sizeKb,
        sharePercent,
        entryCount: e.entryCount,
        isHeavy: e.bytes >= 100 * 1024 || sharePercent >= 35,
      };
    })
    .sort((a, b) => b.bytes - a.bytes);

  const totalKb = Number((totalBytes / 1024).toFixed(1));
  const warningLevel: "ok" | "warn" | "high" =
    totalBytes >= 5 * 1024 * 1024
      ? "high"
      : totalBytes >= 1024 * 1024
        ? "warn"
        : "ok";

  return {
    totalBytes,
    totalKb,
    backupsTotalKb: Number(backupsTotalKb.toFixed(1)),
    sectionCount: sections.length,
    warningLevel,
    sections,
  };
}

export interface StateBackupSectionDiff {
  key: string;
  label: string;
  currentCount: number;
  backupCount: number;
  delta: number;
  currentKb: number;
  backupKb: number;
}

export interface StateBackupDiffResult {
  currentTotalKb: number;
  backupTotalKb: number;
  changedCount: number;
  unchangedCount: number;
  addedSections: number;
  removedSections: number;
  sections: StateBackupSectionDiff[];
}

function measureStateValue(value: unknown): { count: number; kb: number } {
  if (value === undefined || value === null) return { count: 0, kb: 0 };
  const bytes = Buffer.byteLength(JSON.stringify(value) ?? "", "utf8");
  const count = Array.isArray(value)
    ? value.length
    : typeof value === "object"
      ? Object.keys(value as Record<string, unknown>).length
      : 1;
  return { count, kb: Number((bytes / 1024).toFixed(1)) };
}

export function computeStateBackupDiff(
  currentObj: Record<string, unknown>,
  backupObj: Record<string, unknown>,
): StateBackupDiffResult {
  const keys = new Set<string>([
    ...Object.keys(currentObj),
    ...Object.keys(backupObj),
  ]);
  const sections: StateBackupSectionDiff[] = [];
  let changedCount = 0;
  let unchangedCount = 0;
  let addedSections = 0;
  let removedSections = 0;

  for (const key of keys) {
    const cur = measureStateValue(currentObj[key]);
    const bak = measureStateValue(backupObj[key]);
    const delta = bak.count - cur.count;
    const isChanged = delta !== 0 || cur.kb !== bak.kb;
    if (isChanged) {
      changedCount += 1;
      if (delta > 0) addedSections += 1;
      else if (delta < 0) removedSections += 1;
    } else {
      unchangedCount += 1;
    }
    sections.push({
      key,
      label: STATE_SECTION_LABELS[key] ?? key,
      currentCount: cur.count,
      backupCount: bak.count,
      delta,
      currentKb: cur.kb,
      backupKb: bak.kb,
    });
  }

  sections.sort((a, b) => {
    const aCh = a.delta !== 0 || a.currentKb !== a.backupKb ? 1 : 0;
    const bCh = b.delta !== 0 || b.currentKb !== b.backupKb ? 1 : 0;
    if (bCh !== aCh) return bCh - aCh;
    if (Math.abs(b.delta) !== Math.abs(a.delta)) {
      return Math.abs(b.delta) - Math.abs(a.delta);
    }
    return b.backupKb - a.backupKb;
  });

  const currentTotalKb = Number(
    (Buffer.byteLength(JSON.stringify(currentObj), "utf8") / 1024).toFixed(1),
  );
  const backupTotalKb = Number(
    (Buffer.byteLength(JSON.stringify(backupObj), "utf8") / 1024).toFixed(1),
  );

  return {
    currentTotalKb,
    backupTotalKb,
    changedCount,
    unchangedCount,
    addedSections,
    removedSections,
    sections,
  };
}

function buildOpsResponse() {
  const backupPaths = listStateBackups(STATE_BACKUP_DIR);
  const backups = backupPaths.map((fp) => {
    let sizeKb = 0;
    let mtimeMs = 0;
    try {
      const st = fs.statSync(fp);
      sizeKb = Number((st.size / 1024).toFixed(1));
      mtimeMs = st.mtimeMs;
    } catch {
      // ignore
    }
    return {
      fileName: path.basename(fp),
      sizeKb,
      mtimeMs,
    };
  });
  const backupsTotalKb = backups.reduce((s, b) => s + b.sizeKb, 0);
  const storage = buildStateStorageBreakdown(backupsTotalKb);
  const stateSizeKb = storage.totalKb;

  return {
    stateSizeKb,
    backupMaxGenerations: getBackupMaxGenerations(),
    backups,
    storage,
    presence: getBotPresenceConfig(),
  };
}

function isSafeBackupFileName(fileName: string): boolean {
  return (
    /^[A-Za-z0-9._-]+\.json$/.test(fileName) &&
    path.basename(fileName) === fileName &&
    !fileName.includes("..")
  );
}

function createManualBackupNow(prefix = "state-manual"): {
  fileName: string;
  sizeKb: number;
} {
  flushPersistStateSync(true);
  fs.mkdirSync(STATE_BACKUP_DIR, { recursive: true });
  const now = new Date();
  const stamp = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}_${String(now.getHours()).padStart(2, "0")}${String(now.getMinutes()).padStart(2, "0")}${String(now.getSeconds()).padStart(2, "0")}`;
  const fileName = `${prefix}-${stamp}.json`;
  const dest = path.join(STATE_BACKUP_DIR, fileName);
  if (fs.existsSync(STATE_FILE_PATH)) {
    fs.copyFileSync(STATE_FILE_PATH, dest);
  } else {
    fs.writeFileSync(dest, "{}", "utf8");
  }
  const sizeKb = Number((fs.statSync(dest).size / 1024).toFixed(1));
  return { fileName, sizeKb };
}

function deleteMonitorEntry(kind: string, id: string): boolean {
  switch (kind) {
    case "watch":
      return Boolean(removeWatchSubscription(id));
    case "github":
      return Boolean(removeGitHubWatch(id));
    case "rss":
      return Boolean(removeRssSubscription(id));
    case "steam":
      return Boolean(removeSteamWatch(id));
    case "weather":
      return removeChannelWeatherAlert(id);
    case "quake":
      return removeChannelQuakeAlert(id);
    case "train":
      return Boolean(removeTrainAlert(id));
    case "price":
      return Boolean(removePriceAlert(id));
    default:
      return false;
  }
}

function deleteTaskEntry(kind: string, id: string): boolean {
  switch (kind) {
    case "reminder":
      return removeReminder(id);
    case "digest":
      return removeChannelDigest(id);
    case "mute":
      return unmuteChannel(id);
    case "scheduled":
      return Boolean(removeScheduledAnnouncement(id));
    default:
      return false;
  }
}

export function createDashboardServer(
  options: Omit<DashboardOptions, "port" | "host">,
): DashboardServerHandle {
  const sseClients = new Set<ServerResponse>();
  let debounceTimer: ReturnType<typeof setTimeout> | null = null;
  let pendingReason = "state";

  const broadcastUpdate = (reason: string) => {
    pendingReason = reason;
    if (debounceTimer) return;
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      const payload = `event: update\ndata: ${JSON.stringify({ reason: pendingReason, ts: Date.now() })}\n\n`;
      for (const clientRes of [...sseClients]) {
        try {
          clientRes.write(payload);
        } catch {
          sseClients.delete(clientRes);
        }
      }
    }, 200);
    debounceTimer.unref();
  };

  const unsubState = subscribeStateChange(() => broadcastUpdate("state"));
  const unsubBreaker = externalApiBreaker.subscribe(() =>
    broadcastUpdate("circuit-breaker"),
  );
  const unsubActivity = subscribeActivityFeed(() =>
    broadcastUpdate("activity"),
  );
  const unsubLog = subscribeLogLine((ev) => {
    const payload = `event: log\ndata: ${JSON.stringify(ev)}\n\n`;
    for (const clientRes of [...sseClients]) {
      try {
        clientRes.write(payload);
      } catch {
        sseClients.delete(clientRes);
      }
    }
  });
  const keepAliveTimer = setInterval(() => {
    for (const clientRes of [...sseClients]) {
      try {
        clientRes.write(": keepalive\n\n");
      } catch {
        sseClients.delete(clientRes);
      }
    }
  }, 25_000);
  keepAliveTimer.unref();

  const metricsHistory: Array<{
    ts: number;
    rssMb: number;
    heapMb: number;
    pingMs: number;
  }> = [];
  const adjustmentLogs: Array<{
    ts: number;
    guildId: string;
    guildName: string;
    userId: string;
    userName: string;
    coinDelta: number;
    xpDelta: number;
    setLevel: number | null;
    beforeBalance: number;
    afterBalance: number;
    beforeXp: number;
    afterXp: number;
    beforeLevel: number;
    afterLevel: number;
    memo: string;
  }> = [];
  const dashboardAuditLogs: Array<{
    ts: number;
    method: string;
    path: string;
    category: string;
    label: string;
    statusCode: number;
    ok: boolean;
  }> = [];
  const sampleMetrics = () => {
    const mem = process.memoryUsage();
    const cs = options.getClientStats?.();
    metricsHistory.push({
      ts: Date.now(),
      rssMb: Number((mem.rss / 1024 / 1024).toFixed(1)),
      heapMb: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
      pingMs: Math.max(0, Math.round(cs?.pingMs ?? 0)),
    });
    if (metricsHistory.length > 60) {
      metricsHistory.splice(0, metricsHistory.length - 60);
    }
  };
  sampleMetrics();
  const metricsTimer = setInterval(sampleMetrics, 30_000);
  metricsTimer.unref();

  const server = http.createServer(async (req, res) => {
    try {
      const method = req.method ?? "GET";
      const url = new URL(req.url ?? "/", "http://127.0.0.1");

      if (url.pathname.startsWith("/api/") && !checkAuth(req, url, options.token)) {
        sendJson(res, 401, { error: "Unauthorized" });
        return;
      }

      if (
        (method === "POST" || method === "DELETE") &&
        url.pathname.startsWith("/api/") &&
        url.pathname !== "/api/audit-log"
      ) {
        const meta = describeDashboardAuditAction(method, url.pathname);
        res.on("finish", () => {
          dashboardAuditLogs.unshift({
            ts: Date.now(),
            method,
            path: url.pathname,
            category: meta.category,
            label: meta.label,
            statusCode: res.statusCode,
            ok: res.statusCode >= 200 && res.statusCode < 400,
          });
          if (dashboardAuditLogs.length > 200) {
            dashboardAuditLogs.length = 200;
          }
        });
      }

      if (method === "GET" && url.pathname === "/api/audit-log") {
        sendJson(res, 200, {
          total: dashboardAuditLogs.length,
          items: dashboardAuditLogs,
        });
        return;
      }

      if (method === "DELETE" && url.pathname === "/api/audit-log") {
        dashboardAuditLogs.length = 0;
        sendJson(res, 200, { ok: true });
        return;
      }

      if (method === "GET" && url.pathname === "/api/events") {
        res.writeHead(200, {
          "Content-Type": "text/event-stream; charset=utf-8",
          "Cache-Control": "no-cache, no-transform",
          Connection: "keep-alive",
        });
        res.write(`event: connected\ndata: ${JSON.stringify({ ts: Date.now() })}\n\n`);
        sseClients.add(res);
        req.on("close", () => {
          sseClients.delete(res);
        });
        return;
      }

      if (method === "GET" && (url.pathname === "/" || url.pathname === "/index.html")) {
        res.writeHead(200, {
          "Content-Type": "text/html; charset=utf-8",
          "Cache-Control": "no-store",
        });
        res.end(DASHBOARD_HTML);
        return;
      }

      const clientStats = options.getClientStats?.() ?? {
        guilds: 0,
        pingMs: -1,
        guildNames: {},
      };
      const guildNames = clientStats.guildNames ?? {};

      if (method === "GET" && url.pathname === "/api/overview") {
        const mem = process.memoryUsage();
        sendJson(res, 200, {
          pid: process.pid,
          nodeVersion: process.version,
          uptimeSec: Math.floor(process.uptime()),
          geminiBilling: getGeminiBillingConfig(),
          memoryMb: {
            rss: Number((mem.rss / 1024 / 1024).toFixed(1)),
            heapUsed: Number((mem.heapUsed / 1024 / 1024).toFixed(1)),
          },
          client: {
            guilds: clientStats.guilds,
            pingMs: clientStats.pingMs,
            botTag: clientStats.botTag,
          },
          environment: {
            geminiModel: config.geminiModel,
            fallbackModels: [...config.geminiFallbackModels],
            splitByGuild: isGuildSplitPersistenceEnabled(),
            checklist: buildEnvChecklist(),
          },
          permissionChecks: clientStats.permissionChecks ?? [],
          textChannels: clientStats.textChannels ?? [],
          voiceChannels: clientStats.voiceChannels ?? [],
          roles: clientStats.roles ?? [],
          recentActivities: getRecentActivityEvents(50),
          metricsHistory,
          schedulers: getRegisteredSchedulers(),
          circuitBreakers: externalApiBreaker.getAllStatuses(),
        });
        return;
      }

      if (method === "GET" && url.pathname === "/api/commands/analytics") {
        sendJson(res, 200, buildCommandAnalyticsResponse());
        return;
      }

      if (method === "GET" && url.pathname === "/api/commands") {
        sendJson(res, 200, buildCommandsResponse());
        return;
      }

      if (method === "GET" && url.pathname === "/api/usage") {
        sendJson(
          res,
          200,
          buildUsageResponse(url.searchParams.get("month"), guildNames),
        );
        return;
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
          return;
        }
        if (!Number.isFinite(maxTokens) || maxTokens < 1000) {
          sendJson(res, 400, {
            error: "maxTokens must be at least 1000",
          });
          return;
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
        return;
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
        return;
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
          return;
        }
        const saved = setUsageBudgetConfig(Math.round(body.monthlyBudgetJpy));
        sendJson(res, 200, { ok: true, budgetJpy: saved.monthlyBudgetJpy });
        return;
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
          return;
        }
        const validFreqs: UsageNotifyFrequency[] = ["daily", "weekly", "monthly"];
        const frequency: UsageNotifyFrequency =
          body.frequency && validFreqs.includes(body.frequency)
            ? body.frequency
            : "monthly";
        const time = (body.time?.trim() || "09:00");
        if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(time)) {
          sendJson(res, 400, { error: "time must be HH:MM (00:00 - 23:59)" });
          return;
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
        return;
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
          return;
        }
        if (!options.onTestUsageNotify) {
          sendJson(res, 501, {
            error: "Test usage notify is unavailable in this environment",
          });
          return;
        }
        const outcome = await options.onTestUsageNotify(cfg);
        sendJson(res, 200, { ok: true, outcome });
        return;
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/usage/notifies/")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/usage/notifies/".length),
        );
        const removed = removeUsageNotify(id);
        sendJson(res, removed ? 200 : 404, { ok: removed });
        return;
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
            ? (body.reason?.trim().slice(0, 120) || undefined)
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
        sendJson(res, 200, { ok: true, geminiBilling: saved });
        return;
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
          return;
        }
        const enabled = body.enabled !== false;
        const reason = body.reason?.trim().slice(0, 120) || undefined;
        const saved = setGuildGeminiBillingDisabled(guildId, !enabled, {
          reason,
          updatedAt: Date.now(),
          updatedBy: "Dashboard",
        });
        sendJson(res, 200, { ok: true, guildId, enabled, geminiBilling: saved });
        return;
      }

      if (method === "GET" && url.pathname === "/api/pets") {
        sendJson(res, 200, buildPetsResponse(guildNames));
        return;
      }

      if (
        method === "GET" &&
        url.pathname.startsWith("/api/pets/") &&
        url.pathname.endsWith("/gif")
      ) {
        const rawGuildId = url.pathname
          .slice("/api/pets/".length, -"/gif".length);
        const guildId = decodeURIComponent(rawGuildId);
        const pet = getGuildPet(guildId);
        if (!pet) {
          sendJson(res, 404, { error: "Pet not found" });
          return;
        }
        const decayed = applyPetDecay(pet, Date.now());
        const gif = renderPetCardGif(decayed);
        res.writeHead(200, {
          "Content-Type": "image/gif",
          "Cache-Control": "no-store",
        });
        res.end(gif);
        return;
      }

      if (method === "GET" && url.pathname === "/api/community/members") {
        sendJson(
          res,
          200,
          buildMemberProfilesResponse(url.searchParams.get("q"), guildNames),
        );
        return;
      }

      if (method === "GET" && url.pathname === "/api/community") {
        const comm = buildCommunityResponse(
          url.searchParams.get("guildId"),
          guildNames,
        );
        sendJson(res, 200, {
          ...comm,
          adjustmentLogs,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/community/adjust") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          userId?: string;
          userName?: string;
          coinDelta?: number;
          xpDelta?: number;
          setLevel?: number | null;
          memo?: string;
        };
        const guildId = body.guildId?.trim();
        const userId = body.userId?.trim();
        if (!guildId || !userId) {
          sendJson(res, 400, { error: "guildId and userId are required" });
          return;
        }
        const coinDelta =
          body.coinDelta !== undefined && Number.isFinite(Number(body.coinDelta))
            ? Math.trunc(Number(body.coinDelta))
            : 0;
        const xpDelta =
          body.xpDelta !== undefined && Number.isFinite(Number(body.xpDelta))
            ? Math.trunc(Number(body.xpDelta))
            : 0;
        const rawSetLevel =
          body.setLevel !== undefined &&
          body.setLevel !== null &&
          String(body.setLevel).trim() !== ""
            ? Math.trunc(Number(body.setLevel))
            : null;
        if (
          rawSetLevel !== null &&
          (!Number.isFinite(rawSetLevel) || rawSetLevel < 1 || rawSetLevel > MAX_RANK_LEVEL)
        ) {
          sendJson(res, 400, {
            error: `setLevel must be an integer between 1 and ${MAX_RANK_LEVEL}`,
          });
          return;
        }
        if (coinDelta === 0 && xpDelta === 0 && rawSetLevel === null) {
          sendJson(res, 400, {
            error: "coinDelta, xpDelta, or setLevel is required",
          });
          return;
        }
        const memo = (body.memo?.trim() || "手動調整").slice(0, 200);
        const now = Date.now();
        const existingCoin = getGuildCoinUser(guildId, userId);
        const existingXp = getGuildUserXp(guildId, userId);
        const resolvedName =
          body.userName?.trim() ||
          existingCoin?.userName ||
          existingXp?.userName ||
          userId;

        const beforeBalance = existingCoin?.balance ?? 0;
        let afterBalance = beforeBalance;
        if (coinDelta !== 0) {
          const updatedCoin = addGuildCoins(
            guildId,
            userId,
            resolvedName,
            coinDelta,
            now,
          );
          afterBalance = updatedCoin.balance;
        }

        const beforeXp = existingXp?.xp ?? 0;
        const beforeLevel = calculateLevelFromXp(beforeXp).level;
        let afterXp = beforeXp;
        let afterLevel = beforeLevel;
        if (rawSetLevel !== null || xpDelta !== 0) {
          afterXp =
            rawSetLevel !== null
              ? xpRequiredForLevel(rawSetLevel)
              : Math.max(0, beforeXp + xpDelta);
          afterLevel = calculateLevelFromXp(afterXp).level;
          setGuildUserXp(guildId, {
            userId,
            userName: resolvedName,
            xp: afterXp,
            level: afterLevel,
            messages: existingXp?.messages ?? 0,
            commands: existingXp?.commands ?? 0,
            updatedAt: now,
          });
        }

        const guildName = guildNames[guildId] ?? guildId;
        const logEntry = {
          ts: now,
          guildId,
          guildName,
          userId,
          userName: resolvedName,
          coinDelta,
          xpDelta: afterXp - beforeXp,
          setLevel: rawSetLevel,
          beforeBalance,
          afterBalance,
          beforeXp,
          afterXp,
          beforeLevel,
          afterLevel,
          memo,
        };
        adjustmentLogs.unshift(logEntry);
        if (adjustmentLogs.length > 30) {
          adjustmentLogs.splice(30);
        }

        const summaryParts: string[] = [];
        if (coinDelta !== 0) {
          summaryParts.push(
            `Coin ${coinDelta > 0 ? "+" : ""}${coinDelta} (${beforeBalance}→${afterBalance})`,
          );
        }
        if (afterXp !== beforeXp || rawSetLevel !== null) {
          summaryParts.push(
            `XP ${afterXp - beforeXp >= 0 ? "+" : ""}${afterXp - beforeXp} (Lv.${beforeLevel}→Lv.${afterLevel})`,
          );
        }
        const summary = `[手動調整] ${summaryParts.join(" / ")} — ${memo}`;
        recordActivityEvent({
          kind: "system",
          guildName,
          userName: resolvedName,
          summary,
        });
        console.log(`[Dashboard:Adjust] (${guildName}) ${resolvedName}: ${summary}`);

        sendJson(res, 200, { ok: true, entry: logEntry });
        return;
      }

      if (method === "POST" && url.pathname === "/api/community/rank-rewards") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          action?: "upsert" | "remove" | "notify";
          level?: number;
          roleId?: string;
          notifyLevelUp?: boolean;
          notifyChannelId?: string | null;
        };
        const guildId = body.guildId?.trim();
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        const current = getGuildRankConfig(guildId);
        const nextRewards: Record<number, string> = {
          ...(current.roleRewards ?? {}),
        };
        let notifyLevelUp = current.notifyLevelUp;
        let notifyChannelId = current.notifyChannelId;

        if (body.action === "remove") {
          const level = Math.trunc(Number(body.level));
          if (!Number.isFinite(level) || level < 1 || level > MAX_RANK_LEVEL) {
            sendJson(res, 400, {
              error: `valid level (1-${MAX_RANK_LEVEL}) is required`,
            });
            return;
          }
          delete nextRewards[level];
        } else if (body.action === "notify") {
          if (typeof body.notifyLevelUp === "boolean") {
            notifyLevelUp = body.notifyLevelUp;
          }
          if (body.notifyChannelId === null || body.notifyChannelId === "") {
            notifyChannelId = undefined;
          } else if (typeof body.notifyChannelId === "string") {
            notifyChannelId = body.notifyChannelId.trim();
          }
        } else {
          // upsert
          const level = Math.trunc(Number(body.level));
          const roleId = body.roleId?.trim();
          if (!Number.isFinite(level) || level < 1 || level > MAX_RANK_LEVEL || !roleId) {
            sendJson(res, 400, {
              error: `level (1-${MAX_RANK_LEVEL}) and roleId are required`,
            });
            return;
          }
          nextRewards[level] = roleId;
        }

        setGuildRankConfig({
          guildId,
          notifyLevelUp,
          notifyChannelId,
          roleRewards: nextRewards,
          updatedAt: Date.now(),
        });
        const sortedRewards = Object.entries(nextRewards)
          .map(([lv, roleId]) => ({ level: Number(lv), roleId }))
          .sort((a, b) => a.level - b.level);
        sendJson(res, 200, {
          ok: true,
          guildId,
          rankConfig: {
            notifyLevelUp,
            notifyChannelId: notifyChannelId ?? null,
            roleRewards: sortedRewards,
          },
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/monitors/price/refresh") {
        const alerts = getAllPriceAlerts();
        const uniqueSymbols = [...new Set(alerts.map((a) => a.symbol))];
        const fetcher = options.fetchPriceQuoteFn ?? fetchMarketQuote;
        const quotes = new Map<string, { price: number; currency: string }>();
        let errors = 0;
        for (const sym of uniqueSymbols) {
          try {
            quotes.set(sym, await fetcher(sym));
          } catch {
            errors += 1;
          }
        }
        let updated = 0;
        const nowTs = Date.now();
        for (const alert of alerts) {
          const q = quotes.get(alert.symbol);
          if (!q) continue;
          savePriceAlert({
            ...alert,
            lastPrice: q.price,
            lastCheckedAt: nowTs,
          });
          updated += 1;
        }
        sendJson(res, 200, { ok: true, updated, errors });
        return;
      }

      if (method === "GET" && url.pathname === "/api/monitors") {
        sendJson(res, 200, buildMonitorsResponse());
        return;
      }

      if (method === "POST" && url.pathname === "/api/monitors") {
        const body = (await readJsonBody(req)) as {
          kind?: string;
          channelId?: string;
          repo?: string;
          mode?: "releases" | "prs";
          feedUrl?: string;
          title?: string;
          lineName?: string;
          commuteOnly?: boolean;
          areaKey?: string;
          platform?: "youtube" | "twitch";
          target?: string;
          targetId?: string;
          displayName?: string;
          url?: string;
          mentionRoleId?: string;
          includeShorts?: boolean;
          includeLive?: boolean;
          appId?: string;
          name?: string;
          symbol?: string;
          direction?: "above" | "below";
          targetPrice?: number;
          currency?: string;
          minScale?: number;
          prefectureFilter?: string;
        };
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        const id = crypto.randomBytes(4).toString("hex");
        if (body.kind === "github") {
          const repo = body.repo?.trim();
          if (!repo || !/^[^/\s]+\/[^/\s]+$/.test(repo)) {
            sendJson(res, 400, { error: "repo must be owner/repo" });
            return;
          }
          const mode = body.mode === "prs" ? "prs" : "releases";
          saveGitHubWatch({ id, channelId, repo, mode, createdAt: Date.now() });
          sendJson(res, 200, { ok: true, kind: "github", id });
          return;
        }
        if (body.kind === "rss") {
          const feedUrl = body.feedUrl?.trim();
          if (!feedUrl || !/^https?:\/\//i.test(feedUrl)) {
            sendJson(res, 400, { error: "valid http(s) feedUrl is required" });
            return;
          }
          saveRssSubscription({
            id,
            channelId,
            feedUrl,
            title: body.title?.trim() || feedUrl,
            summarize: true,
            createdAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, kind: "rss", id });
          return;
        }
        if (body.kind === "train") {
          const lineName = body.lineName?.trim();
          if (!lineName) {
            sendJson(res, 400, { error: "lineName is required" });
            return;
          }
          saveTrainAlert({
            id,
            channelId,
            userId: "dashboard",
            lineName,
            commuteOnly: body.commuteOnly !== false,
            createdAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, kind: "train", id });
          return;
        }
        if (body.kind === "weather") {
          const area = findWeatherArea(body.areaKey?.trim() ?? "");
          if (!area) {
            sendJson(res, 400, { error: "valid areaKey is required" });
            return;
          }
          setChannelWeatherAlert({
            channelId,
            areaKey: area.key,
            areaName: area.name,
            morningReportEnabled: true,
            morningReportHour: 7,
          });
          sendJson(res, 200, { ok: true, kind: "weather", id: channelId });
          return;
        }
        if (body.kind === "watch") {
          const platform = body.platform === "twitch" ? "twitch" : "youtube";
          const rawTarget = (body.target ?? body.targetId ?? "").trim();
          if (!rawTarget) {
            sendJson(res, 400, { error: "target (URL / @handle / ID) is required" });
            return;
          }
          const resolver = options.resolveWatchTargetFn ?? resolveWatchTarget;
          let resolved: Awaited<ReturnType<typeof resolveWatchTarget>>;
          try {
            resolved = await resolver(platform, rawTarget);
          } catch (err) {
            sendJson(res, 400, {
              error: err instanceof Error ? err.message : String(err),
            });
            return;
          }
          const dup = getAllWatchSubscriptions().find(
            (w) =>
              w.channelId === channelId &&
              w.platform === platform &&
              w.targetId === resolved.targetId,
          );
          if (dup) {
            sendJson(res, 409, {
              error: `すでにこのチャンネルで監視中です (${dup.displayName} / ID: ${dup.id})`,
            });
            return;
          }
          const entry = {
            id,
            channelId,
            platform,
            targetId: resolved.targetId,
            displayName: body.displayName?.trim() || resolved.displayName,
            url: body.url?.trim() || resolved.url,
            lastItemId: resolved.lastItemId,
            isLive: resolved.isLive,
            includeShorts:
              platform === "youtube" ? body.includeShorts === true : undefined,
            includeLive:
              platform === "youtube" ? body.includeLive !== false : undefined,
            mentionRoleId: body.mentionRoleId?.trim() || undefined,
            createdAt: Date.now(),
          } as const;
          saveWatchSubscription({ ...entry });
          sendJson(res, 200, { ok: true, kind: "watch", id, entry });
          return;
        }
        if (body.kind === "steam") {
          const appId = body.appId?.trim();
          if (!appId || !/^\d+$/.test(appId)) {
            sendJson(res, 400, { error: "numeric appId is required" });
            return;
          }
          saveSteamWatch({
            id,
            channelId,
            userId: "dashboard",
            appId,
            name: body.name?.trim() || `Steam App ${appId}`,
            createdAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, kind: "steam", id });
          return;
        }
        if (body.kind === "price") {
          const symbol = body.symbol?.trim();
          const targetPrice = Number(body.targetPrice);
          if (!symbol || !Number.isFinite(targetPrice) || targetPrice <= 0) {
            sendJson(res, 400, {
              error: "symbol and positive targetPrice are required",
            });
            return;
          }
          const direction = body.direction === "below" ? "below" : "above";
          savePriceAlert({
            id,
            channelId,
            userId: "dashboard",
            symbol: symbol.toUpperCase(),
            displayName: body.displayName?.trim() || symbol.toUpperCase(),
            direction,
            targetPrice,
            currency: body.currency?.trim().toUpperCase() || "JPY",
            createdAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, kind: "price", id });
          return;
        }
        if (body.kind === "quake") {
          const validScales = new Set([10, 20, 30, 40, 45, 50, 55, 60, 70]);
          const minScale = Number(body.minScale ?? 30);
          if (!validScales.has(minScale)) {
            sendJson(res, 400, { error: "invalid minScale" });
            return;
          }
          setChannelQuakeAlert({
            channelId,
            minScale,
            prefectureFilter: body.prefectureFilter?.trim() || undefined,
            updatedAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, kind: "quake", id: channelId });
          return;
        }
        sendJson(res, 400, { error: "Unsupported monitor kind" });
        return;
      }

      if (method === "POST" && url.pathname === "/api/monitors/watch/options") {
        const body = (await readJsonBody(req)) as {
          id?: string;
          channelId?: string;
          displayName?: string;
          mentionRoleId?: string | null;
          includeShorts?: boolean;
          includeLive?: boolean;
        };
        const id = body.id?.trim();
        if (!id) {
          sendJson(res, 400, { error: "id is required" });
          return;
        }
        const existing = getAllWatchSubscriptions().find((w) => w.id === id);
        if (!existing) {
          sendJson(res, 404, { error: "Watch subscription not found" });
          return;
        }
        const nextChannelId = body.channelId?.trim() || existing.channelId;
        const nextDisplayName =
          body.displayName !== undefined && body.displayName.trim().length > 0
            ? body.displayName.trim().slice(0, 100)
            : existing.displayName;
        const nextMentionRoleId =
          body.mentionRoleId === null || body.mentionRoleId === ""
            ? undefined
            : typeof body.mentionRoleId === "string"
              ? body.mentionRoleId.trim()
              : existing.mentionRoleId;
        const updated = {
          ...existing,
          channelId: nextChannelId,
          displayName: nextDisplayName,
          mentionRoleId: nextMentionRoleId,
          includeShorts:
            existing.platform === "youtube" &&
            typeof body.includeShorts === "boolean"
              ? body.includeShorts
              : existing.includeShorts,
          includeLive:
            existing.platform === "youtube" &&
            typeof body.includeLive === "boolean"
              ? body.includeLive
              : existing.includeLive,
        };
        saveWatchSubscription(updated);
        sendJson(res, 200, {
          ok: true,
          id: updated.id,
          channelId: updated.channelId,
          displayName: updated.displayName,
          mentionRoleId: updated.mentionRoleId ?? null,
          includeShorts: updated.includeShorts !== false,
          includeLive: updated.includeLive !== false,
        });
        return;
      }

      if (method === "DELETE" && url.pathname.startsWith("/api/monitors/")) {
        const parts = url.pathname
          .slice("/api/monitors/".length)
          .split("/")
          .map((p) => decodeURIComponent(p));
        const [kind, id] = parts;
        if (!kind || !id) {
          sendJson(res, 400, { error: "Invalid monitor target" });
          return;
        }
        const removed = deleteMonitorEntry(kind, id);
        sendJson(res, removed ? 200 : 404, { ok: removed, kind, id });
        return;
      }

      if (method === "GET" && url.pathname === "/api/tasks") {
        sendJson(res, 200, buildTasksResponse());
        return;
      }

      if (method === "POST" && url.pathname === "/api/tasks/reminders") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          message?: string;
          remindAt?: string | number;
          repeat?: string;
        };
        const channelId = body.channelId?.trim();
        const message = body.message?.trim();
        const ts =
          typeof body.remindAt === "number"
            ? body.remindAt
            : Date.parse(String(body.remindAt ?? ""));
        if (!channelId || !message || !Number.isFinite(ts) || ts <= Date.now()) {
          sendJson(res, 400, {
            error: "channelId, message, and future remindAt are required",
          });
          return;
        }
        const repeat =
          body.repeat === "daily" ||
          body.repeat === "weekly" ||
          body.repeat === "monthly"
            ? body.repeat
            : undefined;
        const id = crypto.randomBytes(4).toString("hex");
        addReminder({
          id,
          channelId,
          userId: "dashboard",
          message: message.slice(0, 500),
          remindAt: ts,
          repeat,
          repeatDayOfMonth:
            repeat === "monthly" ? new Date(ts).getDate() : undefined,
        });
        sendJson(res, 200, { ok: true, id, remindAt: ts, repeat: repeat ?? null });
        return;
      }

      if (method === "POST" && url.pathname === "/api/tasks/digests") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          time?: string;
          topic?: string;
        };
        const channelId = body.channelId?.trim();
        const time = body.time?.trim();
        const topic = body.topic?.trim();
        if (
          !channelId ||
          !time ||
          !/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) ||
          !topic
        ) {
          sendJson(res, 400, {
            error: "channelId, valid time (HH:MM), and topic are required",
          });
          return;
        }
        setChannelDigest({
          channelId,
          time,
          topic: topic.slice(0, 200),
        });
        sendJson(res, 200, { ok: true, channelId, time, topic: topic.slice(0, 200) });
        return;
      }

      if (
        method === "POST" &&
        url.pathname.startsWith("/api/tasks/scheduled/") &&
        url.pathname.endsWith("/send-now")
      ) {
        if (!options.onSendAnnouncement) {
          sendJson(res, 501, { error: "Announcement sender not configured" });
          return;
        }
        const id = decodeURIComponent(
          url.pathname.slice(
            "/api/tasks/scheduled/".length,
            -"/send-now".length,
          ),
        );
        const existing = getAllScheduledAnnouncements().find((s) => s.id === id);
        if (!existing) {
          sendJson(res, 404, { error: "Scheduled announcement not found" });
          return;
        }
        await options.onSendAnnouncement({
          channelId: existing.channelId,
          content: existing.content,
          embed: existing.embed,
        });
        removeScheduledAnnouncement(id);
        sendJson(res, 200, { ok: true, id, sent: true });
        return;
      }

      if (
        method === "POST" &&
        url.pathname.startsWith("/api/tasks/scheduled/")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/tasks/scheduled/".length),
        );
        const existing = getAllScheduledAnnouncements().find((s) => s.id === id);
        if (!existing) {
          sendJson(res, 404, { error: "Scheduled announcement not found" });
          return;
        }
        const body = (await readJsonBody(req)) as {
          content?: string;
          sendAt?: string | number;
          embedTitle?: string;
          embedDescription?: string;
        };
        let nextSendAt = existing.sendAt;
        if (body.sendAt !== undefined && String(body.sendAt).trim() !== "") {
          const ts =
            typeof body.sendAt === "number"
              ? body.sendAt
              : Date.parse(String(body.sendAt));
          if (!Number.isFinite(ts) || ts <= Date.now()) {
            sendJson(res, 400, {
              error: "sendAt must be a valid future date/time",
            });
            return;
          }
          nextSendAt = ts;
        }
        const nextContent =
          body.content !== undefined
            ? body.content.trim().slice(0, 1900) || undefined
            : existing.content;
        let nextEmbed = existing.embed ? { ...existing.embed } : undefined;
        if (
          body.embedTitle !== undefined ||
          body.embedDescription !== undefined
        ) {
          const t =
            body.embedTitle !== undefined
              ? body.embedTitle.trim().slice(0, 250) || undefined
              : nextEmbed?.title;
          const d =
            body.embedDescription !== undefined
              ? body.embedDescription.trim().slice(0, 2000) || undefined
              : nextEmbed?.description;
          if (t || d || nextEmbed?.footer || nextEmbed?.imageUrl) {
            nextEmbed = { ...nextEmbed, title: t, description: d };
          } else {
            nextEmbed = undefined;
          }
        }
        if (!nextContent && !nextEmbed) {
          sendJson(res, 400, {
            error: "content or embed content is required",
          });
          return;
        }
        saveScheduledAnnouncement({
          ...existing,
          sendAt: nextSendAt,
          content: nextContent,
          embed: nextEmbed,
        });
        sendJson(res, 200, { ok: true, id, sendAt: nextSendAt });
        return;
      }

      if (method === "DELETE" && url.pathname.startsWith("/api/tasks/")) {
        const parts = url.pathname
          .slice("/api/tasks/".length)
          .split("/")
          .map((p) => decodeURIComponent(p));
        const [kind, id] = parts;
        if (!kind || !id) {
          sendJson(res, 400, { error: "Invalid task target" });
          return;
        }
        const removed = deleteTaskEntry(kind, id);
        sendJson(res, removed ? 200 : 404, { ok: removed, kind, id });
        return;
      }

      if (method === "GET" && url.pathname === "/api/logs") {
        const rawLevel = (url.searchParams.get("level") ?? "WARN").toUpperCase();
        const level: LogFilterLevel =
          rawLevel === "ERROR" || rawLevel === "WARN" || rawLevel === "ALL"
            ? rawLevel
            : "WARN";
        const rawLines = Number(url.searchParams.get("lines") ?? "50");
        const limit = Math.min(
          100,
          Math.max(5, Number.isFinite(rawLines) ? Math.floor(rawLines) : 50),
        );
        const rawDate = url.searchParams.get("date")?.trim();
        const dateKey =
          rawDate && /^\d{4}-\d{2}-\d{2}$/.test(rawDate) ? rawDate : undefined;

        const files = listLogFiles();
        const result = readRecentLogLines({ dateKey, level, limit });
        const errorSummary = summarizeRecentErrors({
          maxFiles: 7,
          topN: 5,
          sinceMs: getErrorSummaryResetAt(),
        });
        sendJson(res, 200, {
          files,
          ...result,
          errorSummary,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/logs/error-summary/reset") {
        const body = (await readJsonBody(req).catch(() => ({}))) as {
          clear?: boolean;
        };
        const resetAt = setErrorSummaryResetAt(body.clear ? null : Date.now());
        sendJson(res, 200, { ok: true, resetAt });
        return;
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
        return;
      }

      if (method === "GET" && url.pathname === "/api/ai-settings") {
        sendJson(res, 200, buildAiSettingsResponse());
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai-settings/channel") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          model?: string | null;
          thinkingLevel?: ThinkingLevelKey | "default" | null;
        };
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        let appliedModel: string | undefined;
        let appliedThinking: ThinkingLevelKey | undefined;
        if (body.model !== undefined) {
          appliedModel = setChannelModel(channelId, body.model ?? "default");
        }
        if (body.thinkingLevel !== undefined) {
          const level: ThinkingLevelKey =
            body.thinkingLevel === "low" || body.thinkingLevel === "medium"
              ? body.thinkingLevel
              : "high";
          appliedThinking = setChannelThinkingLevel(channelId, level);
        }
        sendJson(res, 200, {
          ok: true,
          channelId,
          model: appliedModel,
          thinkingLevel: appliedThinking,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai-settings/persona") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          presetKey?: string;
          customInstruction?: string;
        };
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        const custom = body.customInstruction?.trim();
        if (custom) {
          const persona = setChannelCustomPersona(
            channelId,
            custom.slice(0, 2000),
          );
          sendJson(res, 200, { ok: true, channelId, persona });
          return;
        }
        const presetKey = body.presetKey?.trim() || "default";
        const persona = setChannelPersonaPreset(channelId, presetKey);
        if (!persona) {
          sendJson(res, 400, { error: `Unknown preset: ${presetKey}` });
          return;
        }
        sendJson(res, 200, { ok: true, channelId, persona });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai/playground") {
        if (!options.onRunPlayground) {
          sendJson(res, 501, { error: "AI playground is not configured" });
          return;
        }
        const body = (await readJsonBody(req)) as {
          prompt?: string;
          channelId?: string;
          model?: string;
          presetKey?: string;
          customInstruction?: string;
          thinkingLevel?: ThinkingLevelKey | "default" | "";
        };
        const prompt = body.prompt?.trim();
        if (!prompt) {
          sendJson(res, 400, { error: "prompt is required" });
          return;
        }
        const channelId = body.channelId?.trim();
        const chModel = channelId ? getChannelModel(channelId) : undefined;
        const chThinking = channelId
          ? getChannelThinkingLevelKey(channelId)
          : undefined;
        const chPersona = channelId ? getChannelPersona(channelId) : undefined;

        const appliedModel =
          body.model?.trim() || chModel || config.geminiModel;
        const appliedThinkingLevel: ThinkingLevelKey =
          body.thinkingLevel === "low" ||
          body.thinkingLevel === "medium" ||
          body.thinkingLevel === "high"
            ? body.thinkingLevel
            : chThinking ?? "high";

        let systemInstruction: string | undefined;
        let appliedPersonaLabel = "標準";
        const customInstruction = body.customInstruction?.trim();
        if (customInstruction) {
          systemInstruction = customInstruction.slice(0, 2000);
          appliedPersonaLabel = "カスタム";
        } else if (body.presetKey?.trim()) {
          const preset = PERSONA_PRESETS[body.presetKey.trim()];
          if (preset) {
            systemInstruction = preset.instruction || undefined;
            appliedPersonaLabel = preset.label;
          }
        } else if (chPersona) {
          systemInstruction = chPersona.instruction || undefined;
          appliedPersonaLabel = chPersona.label;
        }

        const result = await options.onRunPlayground({
          prompt: prompt.slice(0, 4000),
          model: appliedModel,
          systemInstruction,
          thinkingLevel: appliedThinkingLevel,
        });
        sendJson(res, 200, {
          ok: true,
          text: result.text,
          usedModel: result.usedModel,
          latencyMs: result.latencyMs,
          appliedModel,
          appliedThinkingLevel,
          appliedPersonaLabel,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai/playground/compare") {
        if (!options.onRunPlayground) {
          sendJson(res, 501, { error: "AI playground is not configured" });
          return;
        }
        const body = (await readJsonBody(req)) as {
          prompt?: string;
          channelId?: string;
          presetKey?: string;
          customInstruction?: string;
          thinkingLevel?: ThinkingLevelKey | "default" | "";
          modelA?: string;
          modelB?: string;
        };
        const prompt = body.prompt?.trim();
        const modelA = body.modelA?.trim() || "gemini-2.5-flash";
        const modelB = body.modelB?.trim() || "gemini-2.5-pro";
        if (!prompt) {
          sendJson(res, 400, { error: "prompt is required" });
          return;
        }
        const channelId = body.channelId?.trim();
        const chThinking = channelId
          ? getChannelThinkingLevelKey(channelId)
          : undefined;
        const chPersona = channelId ? getChannelPersona(channelId) : undefined;
        const appliedThinkingLevel: ThinkingLevelKey =
          body.thinkingLevel === "low" ||
          body.thinkingLevel === "medium" ||
          body.thinkingLevel === "high"
            ? body.thinkingLevel
            : chThinking ?? "high";

        let systemInstruction: string | undefined;
        let appliedPersonaLabel = "標準";
        const customInstruction = body.customInstruction?.trim();
        if (customInstruction) {
          systemInstruction = customInstruction.slice(0, 2000);
          appliedPersonaLabel = "カスタム";
        } else if (body.presetKey?.trim()) {
          const preset = PERSONA_PRESETS[body.presetKey.trim()];
          if (preset) {
            systemInstruction = preset.instruction || undefined;
            appliedPersonaLabel = preset.label;
          }
        } else if (chPersona) {
          systemInstruction = chPersona.instruction || undefined;
          appliedPersonaLabel = chPersona.label;
        }

        const safePrompt = prompt.slice(0, 4000);
        const [settledA, settledB] = await Promise.allSettled([
          options.onRunPlayground({
            prompt: safePrompt,
            model: modelA,
            systemInstruction,
            thinkingLevel: appliedThinkingLevel,
          }),
          options.onRunPlayground({
            prompt: safePrompt,
            model: modelB,
            systemInstruction,
            thinkingLevel: appliedThinkingLevel,
          }),
        ]);
        const mapSettled = (
          settled: PromiseSettledResult<{
            text: string;
            usedModel: string;
            latencyMs: number;
          }>,
          requestedModel: string,
        ) =>
          settled.status === "fulfilled"
            ? {
                ok: true,
                requestedModel,
                text: settled.value.text,
                usedModel: settled.value.usedModel,
                latencyMs: settled.value.latencyMs,
              }
            : {
                ok: false,
                requestedModel,
                error:
                  settled.reason instanceof Error
                    ? settled.reason.message
                    : String(settled.reason),
              };

        sendJson(res, 200, {
          ok: true,
          appliedThinkingLevel,
          appliedPersonaLabel,
          resultA: mapSettled(settledA, modelA),
          resultB: mapSettled(settledB, modelB),
        });
        return;
      }

      if (method === "GET" && url.pathname === "/api/memories/export") {
        const filterCh = url.searchParams.get("channelId")?.trim();
        const chat = getDashboardChatSettingsSnapshot();
        const items = Object.entries(chat.memories)
          .filter(([ch]) => !filterCh || ch === filterCh)
          .flatMap(([channelId, list]) =>
            list.map((m) => ({
              channelId,
              id: m.id,
              text: m.text,
              addedBy: m.addedBy,
              createdAt: m.createdAt,
            })),
          );
        const dateTag = formatLocalDateKey(new Date());
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="memories-${dateTag}.json"`,
          "Cache-Control": "no-store",
        });
        res.end(
          JSON.stringify(
            { exportedAt: new Date().toISOString(), count: items.length, items },
            null,
            2,
          ),
        );
        return;
      }

      if (method === "POST" && url.pathname === "/api/memories/update") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          id?: string;
          text?: string;
        };
        const channelId = body.channelId?.trim();
        const id = body.id?.trim();
        const text = body.text?.trim();
        if (!channelId || !id || !text) {
          sendJson(res, 400, { error: "channelId, id, and text are required" });
          return;
        }
        const updated = updateChannelMemory(channelId, id, text.slice(0, 500));
        if (!updated) {
          sendJson(res, 404, { error: "Memory entry not found" });
          return;
        }
        sendJson(res, 200, { ok: true, entry: updated });
        return;
      }

      if (method === "POST" && url.pathname === "/api/memories/copy") {
        const body = (await readJsonBody(req)) as {
          fromChannelId?: string;
          id?: string;
          toChannelId?: string;
        };
        const fromChannelId = body.fromChannelId?.trim();
        const id = body.id?.trim();
        const toChannelId = body.toChannelId?.trim();
        if (!fromChannelId || !id || !toChannelId) {
          sendJson(res, 400, {
            error: "fromChannelId, id, and toChannelId are required",
          });
          return;
        }
        const chat = getDashboardChatSettingsSnapshot();
        const source = (chat.memories[fromChannelId] ?? []).find(
          (m) => m.id === id,
        );
        if (!source) {
          sendJson(res, 404, { error: "Source memory not found" });
          return;
        }
        const copied = {
          id: crypto.randomBytes(4).toString("hex"),
          text: source.text,
          addedBy: source.addedBy || "Dashboard",
          createdAt: Date.now(),
        };
        addChannelMemory(toChannelId, copied);
        sendJson(res, 200, { ok: true, toChannelId, entry: copied });
        return;
      }

      if (method === "POST" && url.pathname === "/api/memories/import") {
        const body = (await readJsonBody(req)) as {
          items?: Array<{
            channelId?: string;
            text?: string;
            addedBy?: string;
          }>;
          targetChannelId?: string;
        };
        const rawItems = Array.isArray(body.items) ? body.items : [];
        if (rawItems.length === 0) {
          sendJson(res, 400, { error: "items array is required" });
          return;
        }
        const overrideCh = body.targetChannelId?.trim();
        const chat = getDashboardChatSettingsSnapshot();
        const existingByCh = new Map<string, Set<string>>();
        for (const [ch, list] of Object.entries(chat.memories)) {
          existingByCh.set(ch, new Set(list.map((m) => m.text.trim())));
        }
        let imported = 0;
        let skipped = 0;
        for (const raw of rawItems.slice(0, 500)) {
          const ch = overrideCh || raw?.channelId?.trim() || "";
          const text = raw?.text?.trim().slice(0, 500) || "";
          if (!ch || !text) {
            skipped += 1;
            continue;
          }
          let seen = existingByCh.get(ch);
          if (!seen) {
            seen = new Set<string>();
            existingByCh.set(ch, seen);
          }
          if (seen.has(text)) {
            skipped += 1;
            continue;
          }
          seen.add(text);
          addChannelMemory(ch, {
            id: crypto.randomBytes(4).toString("hex"),
            text,
            addedBy: raw.addedBy?.trim().slice(0, 60) || "Dashboard(Import)",
            createdAt: Date.now(),
          });
          imported += 1;
        }
        sendJson(res, 200, { ok: true, imported, skipped });
        return;
      }

      if (method === "POST" && url.pathname === "/api/memories") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          text?: string;
        };
        const channelId = body.channelId?.trim();
        const text = body.text?.trim();
        if (!channelId || !text) {
          sendJson(res, 400, { error: "channelId and text are required" });
          return;
        }
        const entry = {
          id: crypto.randomBytes(4).toString("hex"),
          text: text.slice(0, 500),
          addedBy: "Dashboard",
          createdAt: Date.now(),
        };
        addChannelMemory(channelId, entry);
        sendJson(res, 200, { ok: true, entry });
        return;
      }

      if (method === "DELETE" && url.pathname.startsWith("/api/memories/")) {
        const parts = url.pathname
          .slice("/api/memories/".length)
          .split("/")
          .map((p) => decodeURIComponent(p));
        const [channelId, id] = parts;
        if (!channelId || !id) {
          sendJson(res, 400, { error: "Invalid memory target" });
          return;
        }
        const removed = Boolean(removeChannelMemory(channelId, id));
        sendJson(res, removed ? 200 : 404, { ok: removed });
        return;
      }

      if (method === "GET" && url.pathname === "/api/guild-admin/export") {
        const guildId = url.searchParams.get("guildId")?.trim();
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        const chat = getDashboardChatSettingsSnapshot();
        const mod = getDashboardModerationSnapshot();
        const guardEnabled = chat.adminGuardGuildIds.includes(guildId);
        const autoMod = mod.autoMods[guildId] ?? null;
        const welcome = mod.welcomes[guildId] ?? null;
        const auditLog = mod.auditLogs[guildId] ?? null;
        const ticket = mod.ticketConfigs[guildId] ?? null;
        const tempVc = mod.tempVcs[guildId] ?? null;
        const birthdayConfig = getGuildBirthdayConfig(guildId) ?? null;
        const birthdays = getGuildBirthdays(guildId);
        const rankConfig = getGuildRankConfig(guildId) ?? null;

        const guildTextChannelIds = (
          options.getClientStats?.()?.textChannels ?? []
        )
          .filter((c) => c.guildId === guildId)
          .map((c) => c.id);
        const memoriesByChannel: Record<
          string,
          Array<{ text: string; addedBy: string; createdAt: number }>
        > = {};
        for (const chId of guildTextChannelIds) {
          const list = chat.memories[chId];
          if (list && list.length > 0) {
            memoriesByChannel[chId] = list.map((m) => ({
              text: m.text,
              addedBy: m.addedBy,
              createdAt: m.createdAt,
            }));
          }
        }

        const payload = {
          version: 1,
          exportedAt: new Date().toISOString(),
          sourceGuildId: guildId,
          sourceGuildName: guildNames[guildId] ?? guildId,
          adminGuard: guardEnabled,
          autoMod,
          welcome,
          auditLog,
          ticket,
          tempVc,
          birthdayConfig,
          birthdays,
          rankConfig,
          memoriesByChannel,
        };
        const body = JSON.stringify(payload, null, 2);
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="guild-config-${guildId.replace(/[^a-zA-Z0-9_-]/g, "")}.json"`,
          "Cache-Control": "no-store",
        });
        res.end(body);
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/import") {
        const body = (await readJsonBody(req)) as {
          targetGuildId?: string;
          targetMemoryChannelId?: string | null;
          config?: {
            adminGuard?: boolean;
            autoMod?: {
              blockInvites?: boolean;
              blockSpam?: boolean;
              spamMaxMessages?: number;
              spamWindowSec?: number;
              deleteOffending?: boolean;
            } | null;
            welcome?: {
              channelId?: string;
              welcomeMessage?: string;
              leaveMessage?: string;
              autoRoleId?: string;
              sendLeave?: boolean;
            } | null;
            birthdayConfig?: {
              channelId?: string;
              hour?: number;
              mentionRoleId?: string;
            } | null;
            birthdays?: Array<{
              userId?: string;
              userName?: string;
              month?: number;
              day?: number;
              repeat?: "yearly" | "once";
              note?: string;
            }>;
            rankConfig?: {
              notifyLevelUp?: boolean;
              notifyChannelId?: string;
              roleRewards?: Record<string, string>;
            } | null;
            memoriesByChannel?: Record<
              string,
              Array<{ text?: string; addedBy?: string }>
            >;
          };
        };
        const targetGuildId = body.targetGuildId?.trim();
        const cfg = body.config;
        if (!targetGuildId || !cfg || typeof cfg !== "object") {
          sendJson(res, 400, {
            error: "targetGuildId and config object are required",
          });
          return;
        }

        const nowTs = Date.now();
        const applied = {
          adminGuard: false,
          autoMod: false,
          welcome: false,
          birthdayConfig: false,
          birthdays: 0,
          rankConfig: false,
          memories: 0,
        };

        if (typeof cfg.adminGuard === "boolean") {
          setGuildAdminGuard(targetGuildId, cfg.adminGuard);
          applied.adminGuard = true;
        }

        if (cfg.autoMod && typeof cfg.autoMod === "object") {
          setGuildAutoModConfig({
            guildId: targetGuildId,
            blockInvites: Boolean(cfg.autoMod.blockInvites),
            blockSpam: Boolean(cfg.autoMod.blockSpam),
            spamMaxMessages: Math.max(
              3,
              Math.min(20, Number(cfg.autoMod.spamMaxMessages) || 5),
            ),
            spamWindowSec: Math.max(
              3,
              Math.min(60, Number(cfg.autoMod.spamWindowSec) || 8),
            ),
            deleteOffending: Boolean(cfg.autoMod.deleteOffending),
            updatedAt: nowTs,
          });
          applied.autoMod = true;
        }

        if (cfg.welcome?.channelId?.trim()) {
          setGuildWelcomeConfig({
            guildId: targetGuildId,
            channelId: cfg.welcome.channelId.trim(),
            welcomeMessage: cfg.welcome.welcomeMessage?.trim() || undefined,
            leaveMessage: cfg.welcome.leaveMessage?.trim() || undefined,
            autoRoleId: cfg.welcome.autoRoleId?.trim() || undefined,
            sendLeave: Boolean(cfg.welcome.sendLeave),
            updatedAt: nowTs,
          });
          applied.welcome = true;
        }

        if (cfg.birthdayConfig?.channelId?.trim()) {
          const rawH = Number(cfg.birthdayConfig.hour);
          setGuildBirthdayConfig({
            guildId: targetGuildId,
            channelId: cfg.birthdayConfig.channelId.trim(),
            hour: Number.isFinite(rawH)
              ? Math.max(0, Math.min(23, Math.trunc(rawH)))
              : 8,
            mentionRoleId: cfg.birthdayConfig.mentionRoleId?.trim() || undefined,
            updatedAt: nowTs,
          });
          applied.birthdayConfig = true;
        }

        if (Array.isArray(cfg.birthdays)) {
          for (const b of cfg.birthdays) {
            const uid = b?.userId?.trim();
            const m = Math.trunc(Number(b?.month));
            const d = Math.trunc(Number(b?.day));
            if (!uid || !Number.isFinite(m) || m < 1 || m > 12 || !Number.isFinite(d) || d < 1 || d > 31) {
              continue;
            }
            setGuildBirthday(targetGuildId, {
              userId: uid,
              userName: (b.userName?.trim() || uid).slice(0, 80),
              month: m,
              day: d,
              repeat: b.repeat === "once" ? "once" : "yearly",
              note: b.note?.trim().slice(0, 120) || undefined,
              updatedAt: nowTs,
            });
            applied.birthdays += 1;
          }
        }

        if (cfg.rankConfig && typeof cfg.rankConfig === "object") {
          const cleanedRewards: Record<string, string> = {};
          for (const [lvKey, roleId] of Object.entries(
            cfg.rankConfig.roleRewards ?? {},
          )) {
            const lvNum = Number(lvKey);
            if (
              Number.isInteger(lvNum) &&
              lvNum >= 1 &&
              typeof roleId === "string" &&
              roleId.trim()
            ) {
              cleanedRewards[String(lvNum)] = roleId.trim();
            }
          }
          setGuildRankConfig({
            guildId: targetGuildId,
            notifyLevelUp: Boolean(cfg.rankConfig.notifyLevelUp),
            notifyChannelId:
              cfg.rankConfig.notifyChannelId?.trim() || undefined,
            roleRewards: cleanedRewards,
            updatedAt: nowTs,
          });
          applied.rankConfig = true;
        }

        if (
          cfg.memoriesByChannel &&
          typeof cfg.memoriesByChannel === "object"
        ) {
          const overrideCh = body.targetMemoryChannelId?.trim() || "";
          for (const [srcCh, list] of Object.entries(cfg.memoriesByChannel)) {
            if (!Array.isArray(list)) continue;
            const destCh = overrideCh || srcCh.trim();
            if (!destCh) continue;
            const existingTexts = new Set(
              getChannelMemories(destCh).map((m) => m.text),
            );
            for (const item of list) {
              const txt = item?.text?.trim().slice(0, 500);
              if (!txt || existingTexts.has(txt)) continue;
              addChannelMemory(destCh, {
                id: crypto.randomBytes(4).toString("hex"),
                text: txt,
                addedBy: item?.addedBy?.trim() || "Import",
                createdAt: nowTs,
              });
              existingTexts.add(txt);
              applied.memories += 1;
            }
          }
        }

        sendJson(res, 200, { ok: true, targetGuildId, applied });
        return;
      }

      if (method === "GET" && url.pathname === "/api/guild-admin") {
        const activeTempVcs = options.getActiveTempVcs
          ? options.getActiveTempVcs()
          : undefined;
        sendJson(
          res,
          200,
          buildGuildAdminResponse(guildNames, activeTempVcs),
        );
        return;
      }

      if (
        method === "POST" &&
        url.pathname === "/api/guild-admin/tempvcs/cleanup"
      ) {
        if (!options.onCleanupEmptyTempVcs) {
          sendJson(res, 501, {
            error: "TempVC cleanup is unavailable in this environment",
          });
          return;
        }
        const result = await options.onCleanupEmptyTempVcs();
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/guild-admin/tempvcs/")
      ) {
        const channelId = decodeURIComponent(
          url.pathname.slice("/api/guild-admin/tempvcs/".length),
        );
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        if (options.onDeleteTempVc) {
          const result = await options.onDeleteTempVc(channelId);
          sendJson(res, 200, { ok: true, channelId, ...result });
          return;
        }
        const removedTracking = removeTrackedTempVc(channelId);
        sendJson(res, removedTracking ? 200 : 404, {
          ok: removedTracking,
          channelId,
          deletedDiscord: false,
          removedTracking,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/guard") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          enabled?: boolean;
        };
        const guildId = body.guildId?.trim();
        if (!guildId || typeof body.enabled !== "boolean") {
          sendJson(res, 400, { error: "guildId and boolean enabled are required" });
          return;
        }
        setGuildAdminGuard(guildId, body.enabled);
        sendJson(res, 200, { ok: true, guildId, enabled: body.enabled });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/ticket") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          enabled?: boolean;
          supportRoleId?: string | null;
          logChannelId?: string | null;
        };
        const guildId = body.guildId?.trim();
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        if (body.enabled === false) {
          removeGuildTicketConfig(guildId);
          sendJson(res, 200, { ok: true, guildId, enabled: false });
          return;
        }
        const prev = getGuildTicketConfig(guildId);
        const supportRoleId =
          body.supportRoleId === null || body.supportRoleId === ""
            ? undefined
            : typeof body.supportRoleId === "string"
              ? body.supportRoleId.trim()
              : prev?.supportRoleId;
        const logChannelId =
          body.logChannelId === null || body.logChannelId === ""
            ? undefined
            : typeof body.logChannelId === "string"
              ? body.logChannelId.trim()
              : prev?.logChannelId;
        setGuildTicketConfig({
          guildId,
          supportRoleId,
          logChannelId,
          counter: prev?.counter ?? 0,
          updatedAt: Date.now(),
        });
        sendJson(res, 200, {
          ok: true,
          guildId,
          enabled: true,
          supportRoleId: supportRoleId ?? null,
          logChannelId: logChannelId ?? null,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/tempvc") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          enabled?: boolean;
          lobbyChannelId?: string;
          nameTemplate?: string;
          userLimit?: number | null;
        };
        const guildId = body.guildId?.trim();
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        if (body.enabled === false) {
          removeGuildTempVcConfig(guildId);
          sendJson(res, 200, { ok: true, guildId, enabled: false });
          return;
        }
        const lobbyChannelId = body.lobbyChannelId?.trim();
        if (!lobbyChannelId) {
          sendJson(res, 400, { error: "lobbyChannelId is required" });
          return;
        }
        const nameTemplate =
          body.nameTemplate?.trim().slice(0, 80) || "🔊 {user} の部屋";
        const limitNum = Number(body.userLimit ?? 0);
        const userLimit =
          Number.isFinite(limitNum) && limitNum >= 1 && limitNum <= 99
            ? Math.floor(limitNum)
            : undefined;
        setGuildTempVcConfig({
          guildId,
          lobbyChannelId,
          nameTemplate,
          userLimit,
          updatedAt: Date.now(),
        });
        sendJson(res, 200, {
          ok: true,
          guildId,
          enabled: true,
          lobbyChannelId,
          nameTemplate,
          userLimit: userLimit ?? null,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/matrix-toggle") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          feature?: string;
          enabled?: boolean;
          channelId?: string;
        };
        const guildId = body.guildId?.trim();
        const feature = body.feature?.trim();
        if (!guildId || !feature || typeof body.enabled !== "boolean") {
          sendJson(res, 400, {
            error: "guildId, feature, and boolean enabled are required",
          });
          return;
        }
        const channelId = body.channelId?.trim();
        if (feature === "guard") {
          setGuildAdminGuard(guildId, body.enabled);
        } else if (feature === "automod") {
          if (body.enabled) {
            setGuildAutoModConfig({
              guildId,
              blockInvites: true,
              blockSpam: true,
              spamMaxMessages: 5,
              spamWindowSec: 8,
              deleteOffending: true,
              updatedAt: Date.now(),
            });
          } else {
            removeGuildAutoModConfig(guildId);
          }
        } else if (feature === "ticket") {
          if (body.enabled) {
            const prev = getGuildTicketConfig(guildId);
            setGuildTicketConfig({
              guildId,
              supportRoleId: prev?.supportRoleId,
              logChannelId: prev?.logChannelId,
              counter: prev?.counter ?? 0,
              updatedAt: Date.now(),
            });
          } else {
            removeGuildTicketConfig(guildId);
          }
        } else if (feature === "audit") {
          if (body.enabled) {
            if (!channelId) {
              sendJson(res, 400, { error: "監査ログの送信先チャンネルを指定してください" });
              return;
            }
            setGuildAuditLogConfig({
              guildId,
              logChannelId: channelId,
              updatedAt: Date.now(),
            });
          } else {
            removeGuildAuditLogConfig(guildId);
          }
        } else if (feature === "welcome") {
          if (body.enabled) {
            if (!channelId) {
              sendJson(res, 400, { error: "ウェルカム通知先チャンネルを指定してください" });
              return;
            }
            setGuildWelcomeConfig({
              guildId,
              channelId,
              welcomeMessage:
                "ようこそ {user} さん！ **{server}** へ！（現在 {memberCount} 人）",
              sendLeave: false,
              updatedAt: Date.now(),
            });
          } else {
            removeGuildWelcomeConfig(guildId);
          }
        } else if (feature === "tempvc") {
          if (body.enabled) {
            if (!channelId) {
              sendJson(res, 400, { error: "TempVC のロビーボイスチャンネルIDを指定してください" });
              return;
            }
            setGuildTempVcConfig({
              guildId,
              lobbyChannelId: channelId,
              nameTemplate: "🔊 {user} の部屋",
              updatedAt: Date.now(),
            });
          } else {
            removeGuildTempVcConfig(guildId);
          }
        } else {
          sendJson(res, 400, { error: `Unsupported feature: ${feature}` });
          return;
        }
        sendJson(res, 200, {
          ok: true,
          guildId,
          feature,
          enabled: body.enabled,
        });
        return;
      }

      if (
        method === "POST" &&
        url.pathname.startsWith("/api/suggestions/") &&
        url.pathname.endsWith("/status")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/suggestions/".length, -"/status".length),
        );
        const body = (await readJsonBody(req)) as {
          status?: string;
          reviewNote?: string;
          notifyDiscord?: boolean;
        };
        const validStatuses: GuildSuggestStatus[] = [
          "open",
          "reviewing",
          "accepted",
          "declined",
        ];
        if (!body.status || !validStatuses.includes(body.status as GuildSuggestStatus)) {
          sendJson(res, 400, { error: "Invalid status" });
          return;
        }
        const existing = getGuildSuggestion(id);
        if (!existing) {
          sendJson(res, 404, { error: "Suggestion not found" });
          return;
        }
        const nextReviewNote =
          body.reviewNote !== undefined
            ? body.reviewNote.trim().slice(0, 500) || undefined
            : existing.reviewNote;
        const updatedEntry: GuildSuggestionEntry = {
          ...existing,
          status: body.status as GuildSuggestStatus,
          reviewNote: nextReviewNote,
          reviewedBy: "Dashboard",
          reviewedAt: Date.now(),
        };
        upsertGuildSuggestion(updatedEntry);
        let discordSync = { messageUpdated: false, notified: false };
        if (options.onSuggestionUpdated) {
          try {
            discordSync = await options.onSuggestionUpdated(updatedEntry, {
              notifyDiscord: body.notifyDiscord !== false,
            });
          } catch (syncErr) {
            console.error("[Dashboard:Suggest] Discord 同期エラー:", syncErr);
          }
        }
        sendJson(res, 200, {
          ok: true,
          id,
          status: updatedEntry.status,
          reviewNote: updatedEntry.reviewNote ?? null,
          discordSync,
        });
        return;
      }

      if (method === "DELETE" && url.pathname.startsWith("/api/quotes/")) {
        const parts = url.pathname
          .slice("/api/quotes/".length)
          .split("/")
          .map((p) => decodeURIComponent(p));
        const [scopeId, id] = parts;
        if (!scopeId || !id) {
          sendJson(res, 400, { error: "Invalid quote target" });
          return;
        }
        const removed = Boolean(removeGuildQuote(scopeId, id));
        sendJson(res, removed ? 200 : 404, { ok: removed });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/events") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          channelId?: string;
          title?: string;
          eventAt?: string | number;
          description?: string;
          capacity?: number | null;
        };
        const channelId = body.channelId?.trim();
        const title = body.title?.trim();
        const ts =
          typeof body.eventAt === "number"
            ? body.eventAt
            : Date.parse(String(body.eventAt ?? ""));
        if (!channelId || !title || !Number.isFinite(ts)) {
          sendJson(res, 400, {
            error: "channelId, title, and valid eventAt are required",
          });
          return;
        }
        const matchedCh = (clientStats.textChannels ?? []).find(
          (c) => c.id === channelId,
        );
        const cap =
          body.capacity !== undefined &&
          body.capacity !== null &&
          Number(body.capacity) > 0
            ? Math.min(500, Math.floor(Number(body.capacity)))
            : undefined;
        const id = crypto.randomBytes(4).toString("hex");
        saveGuildEvent({
          id,
          guildId: body.guildId?.trim() || matchedCh?.guildId || undefined,
          channelId,
          creatorId: "dashboard",
          title: title.slice(0, 100),
          eventAt: ts,
          description: body.description?.trim().slice(0, 500) || undefined,
          capacity: cap,
          rsvps: {},
          closed: false,
          createdAt: Date.now(),
        });
        sendJson(res, 200, { ok: true, id });
        return;
      }

      if (
        method === "POST" &&
        url.pathname.startsWith("/api/guild-admin/events/") &&
        url.pathname.endsWith("/toggle")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice(
            "/api/guild-admin/events/".length,
            -"/toggle".length,
          ),
        );
        const existing = getGuildEvent(id);
        if (!existing) {
          sendJson(res, 404, { error: "Event not found" });
          return;
        }
        const body = (await readJsonBody(req)) as { closed?: boolean };
        const nextClosed =
          typeof body.closed === "boolean" ? body.closed : !existing.closed;
        saveGuildEvent({ ...existing, closed: nextClosed });
        sendJson(res, 200, { ok: true, id, closed: nextClosed });
        return;
      }

      if (
        method === "POST" &&
        url.pathname.startsWith("/api/guild-admin/events/") &&
        url.pathname.endsWith("/remind")
      ) {
        if (!options.onRemindEvent) {
          sendJson(res, 501, { error: "Event reminder sender is not configured" });
          return;
        }
        const eventId = decodeURIComponent(
          url.pathname.slice(
            "/api/guild-admin/events/".length,
            -"/remind".length,
          ),
        );
        const event = getGuildEvent(eventId);
        if (!event) {
          sendJson(res, 404, { error: "Event not found" });
          return;
        }
        const body = (await readJsonBody(req)) as {
          message?: string;
          mentionJoined?: boolean;
          mentionMaybe?: boolean;
        };
        const result = await options.onRemindEvent({
          event,
          message: body.message?.trim().slice(0, 1500) || undefined,
          mentionJoined: body.mentionJoined !== false,
          mentionMaybe: Boolean(body.mentionMaybe),
        });
        sendJson(res, 200, {
          ok: true,
          id: eventId,
          messageId: result.messageId,
          mentionedCount: result.mentionedCount,
        });
        return;
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/guild-admin/events/")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/guild-admin/events/".length),
        );
        const removed = Boolean(removeGuildEvent(id));
        sendJson(res, removed ? 200 : 404, { ok: removed, id });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/birthdays") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          userId?: string;
          userName?: string;
          month?: number;
          day?: number;
          repeat?: string;
          note?: string;
        };
        const guildId = body.guildId?.trim();
        const userId = body.userId?.trim();
        const userName = body.userName?.trim() || userId;
        const month = Math.trunc(Number(body.month));
        const day = Math.trunc(Number(body.day));
        if (
          !guildId ||
          !userId ||
          !Number.isFinite(month) ||
          month < 1 ||
          month > 12 ||
          !Number.isFinite(day) ||
          day < 1 ||
          day > 31
        ) {
          sendJson(res, 400, {
            error: "guildId, userId, month (1-12), and day (1-31) are required",
          });
          return;
        }
        const repeat = body.repeat === "once" ? "once" : "yearly";
        setGuildBirthday(guildId, {
          userId,
          userName: (userName ?? userId).slice(0, 80),
          month,
          day,
          repeat,
          note: body.note?.trim().slice(0, 120) || undefined,
          updatedAt: Date.now(),
        });
        sendJson(res, 200, { ok: true, guildId, userId, month, day, repeat });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/welcome/test") {
        if (!options.onTestWelcome) {
          sendJson(res, 501, { error: "Welcome test sender is not configured" });
          return;
        }
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          welcomeMessage?: string;
          leaveMessage?: string;
          sendLeave?: boolean;
        };
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        const result = await options.onTestWelcome({
          channelId,
          welcomeMessage: body.welcomeMessage?.trim().slice(0, 1500) || undefined,
          leaveMessage: body.leaveMessage?.trim().slice(0, 1500) || undefined,
          sendLeave: Boolean(body.sendLeave),
        });
        sendJson(res, 200, {
          ok: true,
          channelId,
          messageId: result.messageId,
          embedCount: result.embedCount,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/quote-config") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          threshold?: number;
        };
        const guildId = body.guildId?.trim();
        const raw = Math.trunc(Number(body.threshold));
        if (!guildId || !Number.isFinite(raw) || raw < 1 || raw > 20) {
          sendJson(res, 400, { error: "guildId and threshold (1-20) are required" });
          return;
        }
        setGuildQuoteThreshold(guildId, raw);
        sendJson(res, 200, {
          ok: true,
          guildId,
          threshold: getGuildQuoteThreshold(guildId),
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/recap-config") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          enabled?: boolean;
          channelId?: string;
          hour?: number;
        };
        const guildId = body.guildId?.trim();
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        if (body.enabled === false) {
          const removed = removeGuildRecapConfig(guildId);
          sendJson(res, 200, { ok: true, guildId, enabled: false, removed });
          return;
        }
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        const rawH = Number(body.hour);
        const hour = Number.isFinite(rawH)
          ? Math.max(0, Math.min(23, Math.trunc(rawH)))
          : 9;
        setGuildRecapConfig({
          guildId,
          channelId,
          hour,
          updatedAt: Date.now(),
        });
        sendJson(res, 200, { ok: true, guildId, enabled: true, channelId, hour });
        return;
      }

      if (
        method === "GET" &&
        url.pathname === "/api/guild-admin/recap/preview"
      ) {
        const guildId = url.searchParams.get("guildId")?.trim() ?? "";
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        const monthParam = url.searchParams.get("month")?.trim();
        const monthKey = monthParam || formatRecapMonthKey(new Date());
        if (!/^\d{4}-\d{2}$/.test(monthKey)) {
          sendJson(res, 400, { error: "month must be YYYY-MM" });
          return;
        }
        const guildName = guildNames[guildId] ?? guildId;
        const data = collectMonthlyRecapData(guildId, monthKey);
        const monthLabel = formatRecapMonthLabel(monthKey);
        const defaultEditorial = `**【見出し】${monthLabel}の振り返りをお届け！**\n今月もたくさんの会話やゲームで盛り上がりました。来月もみんなで楽しい思い出を作っていきましょう！`;
        sendJson(res, 200, {
          guildId,
          guildName,
          monthKey,
          monthLabel,
          defaultEditorial,
          data,
        });
        return;
      }

      if (
        method === "POST" &&
        url.pathname === "/api/guild-admin/recap/publish"
      ) {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          channelId?: string;
          monthKey?: string;
          useAi?: boolean;
          customEditorial?: string;
        };
        const guildId = body.guildId?.trim() ?? "";
        const channelId = body.channelId?.trim() ?? "";
        if (!guildId || !channelId) {
          sendJson(res, 400, { error: "guildId and channelId are required" });
          return;
        }
        const monthKey = body.monthKey?.trim() || formatRecapMonthKey(new Date());
        if (!/^\d{4}-\d{2}$/.test(monthKey)) {
          sendJson(res, 400, { error: "monthKey must be YYYY-MM" });
          return;
        }
        if (!options.onPublishRecap) {
          sendJson(res, 501, {
            error: "Manual recap publish is unavailable in this environment",
          });
          return;
        }
        const guildName = guildNames[guildId] ?? guildId;
        const result = await options.onPublishRecap({
          guildId,
          guildName,
          channelId,
          monthKey,
          useAi: body.useAi !== false,
          customEditorial: body.customEditorial?.trim() || undefined,
        });
        sendJson(res, 200, { ok: true, monthKey, ...result });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/train-alerts") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          lineName?: string;
          commuteOnly?: boolean;
          mentionRoleId?: string | null;
        };
        const channelId = body.channelId?.trim();
        const lineName = body.lineName?.trim().slice(0, 60);
        if (!channelId || !lineName) {
          sendJson(res, 400, { error: "channelId and lineName are required" });
          return;
        }
        const id = crypto.randomBytes(4).toString("hex");
        saveTrainAlert({
          id,
          channelId,
          userId: "dashboard",
          lineName,
          commuteOnly: Boolean(body.commuteOnly),
          mentionRoleId: body.mentionRoleId?.trim() || undefined,
          createdAt: Date.now(),
        });
        sendJson(res, 200, { ok: true, id, channelId, lineName });
        return;
      }

      if (
        method === "PATCH" &&
        url.pathname.startsWith("/api/guild-admin/train-alerts/")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/guild-admin/train-alerts/".length),
        );
        const existing = getAllTrainAlerts().find((t) => t.id === id);
        if (!existing) {
          sendJson(res, 404, { error: "Train alert not found" });
          return;
        }
        const body = (await readJsonBody(req)) as { commuteOnly?: boolean };
        const nextCommute =
          typeof body.commuteOnly === "boolean"
            ? body.commuteOnly
            : !existing.commuteOnly;
        saveTrainAlert({ ...existing, commuteOnly: nextCommute });
        sendJson(res, 200, { ok: true, id, commuteOnly: nextCommute });
        return;
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/guild-admin/train-alerts/")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/guild-admin/train-alerts/".length),
        );
        const removed = Boolean(removeTrainAlert(id));
        sendJson(res, removed ? 200 : 404, { ok: removed, id });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/birthday-config") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          enabled?: boolean;
          channelId?: string;
          hour?: number;
          mentionRoleId?: string | null;
        };
        const guildId = body.guildId?.trim();
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        if (body.enabled === false) {
          const removed = removeGuildBirthdayConfig(guildId);
          sendJson(res, 200, { ok: true, guildId, enabled: false, removed });
          return;
        }
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required when enabling birthday config" });
          return;
        }
        const rawHour = Number(body.hour);
        const hour = Number.isFinite(rawHour)
          ? Math.max(0, Math.min(23, Math.trunc(rawHour)))
          : 8;
        const mentionRoleId = body.mentionRoleId?.trim() || undefined;
        setGuildBirthdayConfig({
          guildId,
          channelId,
          hour,
          mentionRoleId,
          updatedAt: Date.now(),
        });
        sendJson(res, 200, {
          ok: true,
          guildId,
          enabled: true,
          channelId,
          hour,
          mentionRoleId: mentionRoleId ?? null,
        });
        return;
      }

      if (
        method === "PATCH" &&
        url.pathname.startsWith("/api/guild-admin/birthdays/")
      ) {
        const parts = url.pathname
          .slice("/api/guild-admin/birthdays/".length)
          .split("/")
          .map((p) => decodeURIComponent(p));
        const [guildId, userId] = parts;
        if (!guildId || !userId) {
          sendJson(res, 400, { error: "Invalid birthday target" });
          return;
        }
        const existing = getGuildBirthdays(guildId).find(
          (b) => b.userId === userId,
        );
        if (!existing) {
          sendJson(res, 404, { error: "Birthday entry not found" });
          return;
        }
        const body = (await readJsonBody(req)) as {
          repeat?: string;
          note?: string | null;
        };
        const nextRepeat =
          body.repeat === "once"
            ? "once"
            : body.repeat === "yearly"
              ? "yearly"
              : existing.repeat ?? "yearly";
        const nextNote =
          body.note !== undefined
            ? (body.note?.trim().slice(0, 120) || undefined)
            : existing.note;
        setGuildBirthday(guildId, {
          ...existing,
          repeat: nextRepeat,
          note: nextNote,
          updatedAt: Date.now(),
        });
        sendJson(res, 200, {
          ok: true,
          guildId,
          userId,
          repeat: nextRepeat,
          note: nextNote ?? null,
        });
        return;
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/guild-admin/birthdays/")
      ) {
        const parts = url.pathname
          .slice("/api/guild-admin/birthdays/".length)
          .split("/")
          .map((p) => decodeURIComponent(p));
        const [guildId, userId] = parts;
        if (!guildId || !userId) {
          sendJson(res, 400, { error: "Invalid birthday target" });
          return;
        }
        const removed = removeGuildBirthday(guildId, userId);
        sendJson(res, removed ? 200 : 404, { ok: removed, guildId, userId });
        return;
      }

      if (
        method === "POST" &&
        url.pathname.startsWith("/api/guild-admin/schedule-polls/") &&
        url.pathname.endsWith("/toggle-close")
      ) {
        const pollId = decodeURIComponent(
          url.pathname.slice(
            "/api/guild-admin/schedule-polls/".length,
            -"/toggle-close".length,
          ),
        );
        const existing = getSchedulePoll(pollId);
        if (!existing) {
          sendJson(res, 404, { error: "Schedule poll not found" });
          return;
        }
        saveSchedulePoll({ ...existing, closed: !existing.closed });
        sendJson(res, 200, { ok: true, id: pollId, closed: !existing.closed });
        return;
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/guild-admin/schedule-polls/")
      ) {
        const pollId = decodeURIComponent(
          url.pathname.slice("/api/guild-admin/schedule-polls/".length),
        );
        const removed = removeSchedulePoll(pollId);
        sendJson(res, removed ? 200 : 404, { ok: removed, id: pollId });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/countdowns") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          title?: string;
          targetDate?: string;
          mode?: "milestones" | "daily";
          hour?: number;
          note?: string;
        };
        const channelId = body.channelId?.trim();
        const title = body.title?.trim();
        const targetDate = body.targetDate?.trim();
        if (
          !channelId ||
          !title ||
          !targetDate ||
          !/^\d{4}-\d{2}-\d{2}$/.test(targetDate)
        ) {
          sendJson(res, 400, {
            error: "channelId, title, and targetDate (YYYY-MM-DD) are required",
          });
          return;
        }
        const mode = body.mode === "daily" ? "daily" : "milestones";
        const hourRaw = Number(body.hour ?? 8);
        const hour =
          Number.isFinite(hourRaw) && hourRaw >= 0 && hourRaw <= 23
            ? Math.floor(hourRaw)
            : 8;
        const id = crypto.randomBytes(4).toString("hex");
        saveCountdown({
          id,
          channelId,
          userId: "dashboard",
          title: title.slice(0, 100),
          targetDate,
          mode,
          hour,
          note: body.note?.trim().slice(0, 200) || undefined,
          createdAt: Date.now(),
        });
        sendJson(res, 200, { ok: true, id });
        return;
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/guild-admin/countdowns/")
      ) {
        const id = decodeURIComponent(
          url.pathname.slice("/api/guild-admin/countdowns/".length),
        );
        const removed = Boolean(removeCountdown(id));
        sendJson(res, removed ? 200 : 404, { ok: removed, id });
        return;
      }

      if (method === "GET" && url.pathname === "/api/ops") {
        sendJson(res, 200, buildOpsResponse());
        return;
      }

      if (
        method === "POST" &&
        url.pathname.startsWith("/api/ops/schedulers/") &&
        url.pathname.endsWith("/run")
      ) {
        const name = decodeURIComponent(
          url.pathname.slice("/api/ops/schedulers/".length, -"/run".length),
        );
        const result = await runSchedulerNow(name);
        if (!result) {
          sendJson(res, 404, { error: "Scheduler not found" });
          return;
        }
        sendJson(res, 200, { name, ...result });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/backup") {
        const created = createManualBackupNow();
        sendJson(res, 200, { ok: true, ...created });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/backup/config") {
        const body = (await readJsonBody(req)) as { maxGenerations?: number };
        const raw = Number(body.maxGenerations);
        if (
          !Number.isFinite(raw) ||
          raw < MIN_BACKUP_GENERATIONS ||
          raw > MAX_BACKUP_GENERATIONS_LIMIT
        ) {
          sendJson(res, 400, {
            error: `maxGenerations must be between ${MIN_BACKUP_GENERATIONS} and ${MAX_BACKUP_GENERATIONS_LIMIT}`,
          });
          return;
        }
        const saved = setBackupMaxGenerations(raw);
        sendJson(res, 200, { ok: true, ...saved });
        return;
      }

      if (method === "GET" && url.pathname === "/api/ops/backup/diff") {
        const fileName = url.searchParams.get("file")?.trim() ?? "";
        if (!isSafeBackupFileName(fileName)) {
          sendJson(res, 400, { error: "Invalid backup filename" });
          return;
        }
        const targetPath = path.join(STATE_BACKUP_DIR, fileName);
        if (!fs.existsSync(targetPath)) {
          sendJson(res, 404, { error: "Backup file not found" });
          return;
        }
        let backupObj: Record<string, unknown>;
        try {
          const parsed = JSON.parse(fs.readFileSync(targetPath, "utf8")) as unknown;
          if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
            sendJson(res, 400, { error: "Invalid backup JSON object" });
            return;
          }
          backupObj = parsed as Record<string, unknown>;
        } catch {
          sendJson(res, 400, { error: "Failed to parse backup JSON" });
          return;
        }

        flushPersistStateSync(true);
        let currentObj: Record<string, unknown> = {};
        try {
          if (fs.existsSync(STATE_FILE_PATH)) {
            const curParsed = JSON.parse(
              fs.readFileSync(STATE_FILE_PATH, "utf8"),
            ) as unknown;
            if (curParsed && typeof curParsed === "object" && !Array.isArray(curParsed)) {
              currentObj = curParsed as Record<string, unknown>;
            }
          }
        } catch {
          // ignore
        }

        const diff = computeStateBackupDiff(currentObj, backupObj);
        sendJson(res, 200, { fileName, ...diff });
        return;
      }

      if (method === "GET" && url.pathname === "/api/ops/backup/download") {
        const rawFile = url.searchParams.get("file")?.trim() || "state.json";
        let targetPath: string;
        let downloadName: string;
        if (rawFile === "state.json") {
          flushPersistStateSync(true);
          targetPath = STATE_FILE_PATH;
          downloadName = "state.json";
        } else {
          if (!isSafeBackupFileName(rawFile)) {
            sendJson(res, 400, { error: "Invalid backup filename" });
            return;
          }
          targetPath = path.join(STATE_BACKUP_DIR, rawFile);
          downloadName = rawFile;
        }
        if (!fs.existsSync(targetPath)) {
          sendJson(res, 404, { error: "Backup file not found" });
          return;
        }
        const content = fs.readFileSync(targetPath, "utf8");
        res.writeHead(200, {
          "Content-Type": "application/json; charset=utf-8",
          "Content-Disposition": `attachment; filename="${downloadName}"`,
          "Cache-Control": "no-store",
        });
        res.end(content);
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/backup/restore") {
        const body = (await readJsonBody(req)) as { fileName?: string };
        const fileName = body.fileName?.trim() ?? "";
        if (!isSafeBackupFileName(fileName)) {
          sendJson(res, 400, { error: "Invalid backup filename" });
          return;
        }
        const targetPath = path.join(STATE_BACKUP_DIR, fileName);
        if (!fs.existsSync(targetPath)) {
          sendJson(res, 404, { error: "Backup file not found" });
          return;
        }
        const raw = fs.readFileSync(targetPath, "utf8");
        const parsed = JSON.parse(raw) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
          sendJson(res, 400, { error: "Invalid JSON state object" });
          return;
        }
        const preBackup = createManualBackupNow("state-pre-restore");
        restoreStateFromParsed(parsed as PersistedState);
        sendJson(res, 200, {
          ok: true,
          restoredFrom: fileName,
          preRestoreBackup: preBackup.fileName,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/presence") {
        const body = (await readJsonBody(req)) as {
          mode?: "auto" | "manual";
          kind?: PresenceActivityKind;
          text?: string;
        };
        if (body.mode === "manual") {
          const text = body.text?.trim();
          if (!text) {
            sendJson(res, 400, { error: "text is required in manual mode" });
            return;
          }
          setBotPresenceConfig({
            mode: "manual",
            kind: body.kind ?? "playing",
            text: text.slice(0, 100),
            updatedAt: Date.now(),
          });
        } else {
          setBotPresenceConfig({ mode: "auto", updatedAt: Date.now() });
        }
        options.onPresenceUpdated?.();
        sendJson(res, 200, { ok: true, presence: getBotPresenceConfig() });
        return;
      }

      if (method === "GET" && url.pathname === "/api/games") {
        sendJson(res, 200, buildGamesResponse(guildNames));
        return;
      }

      if (
        method === "DELETE" &&
        url.pathname.startsWith("/api/games/ogiri-hof/")
      ) {
        const parts = url.pathname
          .slice("/api/games/ogiri-hof/".length)
          .split("/")
          .map((p) => decodeURIComponent(p));
        const [scopeId, rawCreatedAt, userId] = parts;
        const createdAt = Number(rawCreatedAt);
        if (!scopeId || !Number.isFinite(createdAt)) {
          sendJson(res, 400, { error: "Invalid Ogiri hall of fame target" });
          return;
        }
        const removed = removeOgiriHallOfFameEntry(
          scopeId,
          createdAt,
          userId || undefined,
        );
        sendJson(res, removed ? 200 : 404, { ok: removed, scopeId, createdAt });
        return;
      }

      if (method === "DELETE" && url.pathname.startsWith("/api/history/")) {
        const channelId = decodeURIComponent(
          url.pathname.slice("/api/history/".length),
        );
        if (!channelId) {
          sendJson(res, 400, { error: "Invalid channelId" });
          return;
        }
        const cleared = clearHistory(channelId);
        sendJson(res, cleared ? 200 : 404, { ok: cleared, channelId });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/cleanup") {
        const summary = runInMemoryCleanup();
        sendJson(res, 200, { ok: true, ...summary });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/poll") {
        const body = (await readJsonBody(req)) as { kind?: string };
        const kind = body.kind;
        if (
          kind !== "watch" &&
          kind !== "github" &&
          kind !== "rss" &&
          kind !== "steam"
        ) {
          sendJson(res, 400, { error: "Invalid poll kind" });
          return;
        }
        if (!options.onTriggerMonitorPoll) {
          sendJson(res, 501, { error: "Monitor poll trigger not configured" });
          return;
        }
        const result = await options.onTriggerMonitorPoll(kind);
        monitorLastCheckMap.set(kind, {
          checkedAt: Date.now(),
          checked: result.checked,
          notified: result.notified,
          errors: result.errors,
        });
        sendJson(res, 200, { ok: true, kind, ...result });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/poll-batch") {
        if (!options.onTriggerMonitorPoll) {
          sendJson(res, 501, { error: "Monitor poll trigger not configured" });
          return;
        }
        const body = (await readJsonBody(req)) as { kinds?: unknown };
        const allowed = new Set(["watch", "github", "rss", "steam"]);
        const kinds = Array.isArray(body.kinds)
          ? ([
              ...new Set(
                body.kinds.filter(
                  (k): k is "watch" | "github" | "rss" | "steam" =>
                    typeof k === "string" && allowed.has(k),
                ),
              ),
            ] as Array<"watch" | "github" | "rss" | "steam">)
          : [];
        if (kinds.length === 0) {
          sendJson(res, 400, { error: "kinds array is required" });
          return;
        }
        const results: Array<{
          kind: string;
          checked: number;
          notified: number;
          errors: number;
        }> = [];
        for (const k of kinds) {
          const r = await options.onTriggerMonitorPoll(k);
          monitorLastCheckMap.set(k, {
            checkedAt: Date.now(),
            checked: r.checked,
            notified: r.notified,
            errors: r.errors,
          });
          results.push({ kind: k, ...r });
        }
        sendJson(res, 200, { ok: true, results });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai-settings/mute") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          muted?: boolean;
        };
        const channelId = body.channelId?.trim();
        if (!channelId || typeof body.muted !== "boolean") {
          sendJson(res, 400, { error: "channelId and boolean muted are required" });
          return;
        }
        if (body.muted) {
          muteChannel(channelId);
        } else {
          unmuteChannel(channelId);
        }
        sendJson(res, 200, { ok: true, channelId, muted: body.muted });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai-settings/translate-bridge") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          pair?: string | null;
        };
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        const validPairs: TranslateBridgePair[] = ["ja-en", "ja-ko", "ja-zh", "en-ko"];
        if (!body.pair || body.pair === "off") {
          removeChannelTranslateBridge(channelId);
          sendJson(res, 200, { ok: true, channelId, pair: null });
          return;
        }
        if (!validPairs.includes(body.pair as TranslateBridgePair)) {
          sendJson(res, 400, { error: "Invalid translate pair" });
          return;
        }
        setChannelTranslateBridge(channelId, body.pair as TranslateBridgePair);
        sendJson(res, 200, { ok: true, channelId, pair: body.pair });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ai-settings/sticky") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          enabled?: boolean;
          title?: string;
          content?: string;
          cooldownSec?: number;
          postNow?: boolean;
        };
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        if (body.enabled === false) {
          removeChannelSticky(channelId);
          sendJson(res, 200, { ok: true, channelId, enabled: false });
          return;
        }
        const content = body.content?.trim();
        if (!content) {
          sendJson(res, 400, { error: "content is required" });
          return;
        }
        setChannelSticky({
          channelId,
          title: body.title?.trim() || undefined,
          content: content.slice(0, 2000),
          cooldownSec: Math.min(300, Math.max(3, Number(body.cooldownSec) || 10)),
          updatedAt: Date.now(),
        });
        let postedNow = false;
        if (body.postNow && options.onRefreshSticky) {
          await options.onRefreshSticky(channelId);
          postedNow = true;
        }
        sendJson(res, 200, { ok: true, channelId, enabled: true, postedNow });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/automod") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          enabled?: boolean;
          blockInvites?: boolean;
          blockSpam?: boolean;
          deleteOffending?: boolean;
          spamMaxMessages?: number;
          spamWindowSec?: number;
        };
        const guildId = body.guildId?.trim();
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        if (body.enabled === false) {
          removeGuildAutoModConfig(guildId);
          sendJson(res, 200, { ok: true, guildId, enabled: false });
          return;
        }
        setGuildAutoModConfig({
          guildId,
          blockInvites: body.blockInvites !== false,
          blockSpam: body.blockSpam !== false,
          deleteOffending: body.deleteOffending !== false,
          spamMaxMessages: Math.min(20, Math.max(3, Number(body.spamMaxMessages) || 5)),
          spamWindowSec: Math.min(60, Math.max(3, Number(body.spamWindowSec) || 8)),
          updatedAt: Date.now(),
        });
        sendJson(res, 200, { ok: true, guildId, enabled: true });
        return;
      }

      if (method === "POST" && url.pathname === "/api/guild-admin/welcome") {
        const body = (await readJsonBody(req)) as {
          guildId?: string;
          enabled?: boolean;
          channelId?: string;
          welcomeMessage?: string;
          leaveMessage?: string;
          sendLeave?: boolean;
        };
        const guildId = body.guildId?.trim();
        if (!guildId) {
          sendJson(res, 400, { error: "guildId is required" });
          return;
        }
        if (body.enabled === false) {
          removeGuildWelcomeConfig(guildId);
          sendJson(res, 200, { ok: true, guildId, enabled: false });
          return;
        }
        const channelId = body.channelId?.trim();
        if (!channelId) {
          sendJson(res, 400, { error: "channelId is required" });
          return;
        }
        setGuildWelcomeConfig({
          guildId,
          channelId,
          welcomeMessage: body.welcomeMessage?.trim() || undefined,
          leaveMessage: body.leaveMessage?.trim() || undefined,
          sendLeave: Boolean(body.sendLeave),
          updatedAt: Date.now(),
        });
        sendJson(res, 200, { ok: true, guildId, enabled: true });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/resync-commands") {
        if (!options.onResyncCommands) {
          sendJson(res, 501, { error: "Command resync not configured" });
          return;
        }
        const result = await options.onResyncCommands();
        sendJson(res, 200, { ok: true, ...result });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/announce") {
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          message?: string;
          embed?: ScheduledAnnouncementEmbed;
          sendAt?: string | number | null;
        };
        const channelId = body.channelId?.trim();
        const content = body.message?.trim() || undefined;
        const embed = body.embed;
        const hasEmbed = Boolean(
          embed &&
            (embed.title?.trim() ||
              embed.description?.trim() ||
              embed.footer?.trim() ||
              embed.imageUrl?.trim()),
        );
        if (!channelId || (!content && !hasEmbed)) {
          sendJson(res, 400, { error: "channelId and message or embed are required" });
          return;
        }

        if (body.sendAt) {
          const ts =
            typeof body.sendAt === "number"
              ? body.sendAt
              : Date.parse(String(body.sendAt));
          if (!Number.isFinite(ts) || ts <= Date.now()) {
            sendJson(res, 400, { error: "sendAt must be a valid future date/time" });
            return;
          }
          const id = crypto.randomBytes(4).toString("hex");
          saveScheduledAnnouncement({
            id,
            channelId,
            sendAt: ts,
            content: content?.slice(0, 1900),
            embed: hasEmbed ? embed : undefined,
            createdAt: Date.now(),
          });
          sendJson(res, 200, { ok: true, scheduled: true, id, sendAt: ts });
          return;
        }

        if (!options.onSendAnnouncement) {
          sendJson(res, 501, { error: "Announcement sender not configured" });
          return;
        }
        await options.onSendAnnouncement({
          channelId,
          content: content?.slice(0, 1900),
          embed: hasEmbed ? embed : undefined,
        });
        sendJson(res, 200, { ok: true, scheduled: false, channelId });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/role-panel") {
        if (!options.onPostRolePanel) {
          sendJson(res, 501, { error: "Role panel poster is not configured" });
          return;
        }
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          title?: string;
          description?: string;
          roles?: Array<{ id?: string; label?: string }>;
        };
        const channelId = body.channelId?.trim();
        const title = body.title?.trim();
        const rawRoles = Array.isArray(body.roles) ? body.roles : [];
        const roles = rawRoles
          .map((r) => ({
            id: r?.id?.trim() ?? "",
            label: r?.label?.trim().slice(0, 80) || undefined,
          }))
          .filter((r) => r.id.length > 0)
          .slice(0, 5);
        if (!channelId || !title || roles.length === 0) {
          sendJson(res, 400, {
            error: "channelId, title, and at least one role are required",
          });
          return;
        }
        const result = await options.onPostRolePanel({
          channelId,
          title: title.slice(0, 100),
          description: body.description?.trim().slice(0, 1000) || undefined,
          roles,
        });
        sendJson(res, 200, {
          ok: true,
          channelId,
          messageId: result.messageId,
          roleCount: result.roleCount,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/ops/verify-panel") {
        if (!options.onPostVerifyPanel) {
          sendJson(res, 501, { error: "Verify panel poster is not configured" });
          return;
        }
        const body = (await readJsonBody(req)) as {
          channelId?: string;
          roleId?: string;
          title?: string;
          description?: string;
          challenge?: boolean;
        };
        const channelId = body.channelId?.trim();
        const roleId = body.roleId?.trim();
        if (!channelId || !roleId) {
          sendJson(res, 400, { error: "channelId and roleId are required" });
          return;
        }
        const result = await options.onPostVerifyPanel({
          channelId,
          roleId,
          title: body.title?.trim().slice(0, 100) || undefined,
          description: body.description?.trim().slice(0, 1500) || undefined,
          challenge: Boolean(body.challenge),
        });
        sendJson(res, 200, {
          ok: true,
          channelId,
          roleId,
          messageId: result.messageId,
          roleName: result.roleName,
        });
        return;
      }

      if (method === "POST" && url.pathname === "/api/circuit-breaker/reset") {
        const body = (await readJsonBody(req)) as { key?: string };
        externalApiBreaker.reset(body.key?.trim() || undefined);
        sendJson(res, 200, {
          ok: true,
          resetKey: body.key?.trim() || "all",
        });
        return;
      }

      sendJson(res, 404, { error: "Not Found" });
    } catch (error) {
      sendJson(res, 500, {
        error: error instanceof Error ? error.message : String(error),
      });
    }
  });

  const dispose = () => {
    unsubState();
    unsubBreaker();
    unsubActivity();
    unsubLog();
    clearInterval(keepAliveTimer);
    clearInterval(metricsTimer);
    if (debounceTimer) {
      clearTimeout(debounceTimer);
      debounceTimer = null;
    }
    for (const clientRes of [...sseClients]) {
      try {
        clientRes.end();
      } catch {
        // ignore
      }
    }
    sseClients.clear();
  };

  return { server, dispose };
}

export async function startDashboardServer(
  options: DashboardOptions,
): Promise<RunningDashboardServer> {
  const host = options.host ?? "127.0.0.1";
  const { server, dispose } = createDashboardServer({
    token: options.token,
    getClientStats: options.getClientStats,
    onPresenceUpdated: options.onPresenceUpdated,
    onTriggerMonitorPoll: options.onTriggerMonitorPoll,
    onSendAnnouncement: options.onSendAnnouncement,
    onResyncCommands: options.onResyncCommands,
    onRunPlayground: options.onRunPlayground,
    resolveWatchTargetFn: options.resolveWatchTargetFn,
    onSuggestionUpdated: options.onSuggestionUpdated,
    onPostRolePanel: options.onPostRolePanel,
    onPostVerifyPanel: options.onPostVerifyPanel,
    onRefreshSticky: options.onRefreshSticky,
    onTestWelcome: options.onTestWelcome,
    onRemindEvent: options.onRemindEvent,
    fetchPriceQuoteFn: options.fetchPriceQuoteFn,
    onTestUsageNotify: options.onTestUsageNotify,
    getActiveTempVcs: options.getActiveTempVcs,
    onDeleteTempVc: options.onDeleteTempVc,
    onCleanupEmptyTempVcs: options.onCleanupEmptyTempVcs,
    onPublishRecap: options.onPublishRecap,
  });

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(options.port, host, () => {
      server.off("error", reject);
      resolve();
    });
  });

  const addr = server.address();
  const boundPort =
    addr && typeof addr === "object" ? addr.port : options.port;
  const url = `http://${host}:${boundPort}`;

  return {
    server,
    url,
    port: boundPort,
    close: () =>
      new Promise<void>((resolve) => {
        dispose();
        server.close(() => resolve());
      }),
  };
}
